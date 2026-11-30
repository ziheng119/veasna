// Official Google client handles ADC and session creation. Chunk PUT/probe follows the
// documented GCS resumable protocol, so committed progress survives process restarts.
const fs = require("fs");
const path = require("path");
const { pipeline } = require("stream/promises");
const S = require("./store");
const A = require("./artifact");
const CHUNK = 8 * 1024 * 1024; // Multiple of GCS's 256 KiB requirement.
function storage() {
  if (process.env.STORAGE_EMULATOR_HOST)
    throw new Error(
      "Cloud emulator endpoints are disabled for production recovery.",
    );
  const { GoogleAuth } = require("google-auth-library");
  class DeadlineAuth extends GoogleAuth {
    request(options) {
      return super.request({
        ...options,
        timeout: 30000,
        signal: options.signal || AbortSignal.timeout(30000),
      });
    }
  }
  const authClient = new DeadlineAuth({
    scopes: ["https://www.googleapis.com/auth/devstorage.read_write"],
    clientOptions: { transporterOptions: { timeout: 30000 } },
  });
  const { Storage } = require("@google-cloud/storage"); // Optional offline path never loads/authenticates Google.
  return new Storage({
    authClient,
    timeout: 30000,
    retryOptions: { autoRetry: false, maxRetries: 0 },
  });
}
const objectName = (m) => `veasna/v1/${m.source}/${m.generation}/${m.id}.vbak`;
function sessionUrl(uri) {
  const u = new URL(uri);
  if (
    u.protocol !== "https:" ||
    !(
      u.hostname === "googleapis.com" || u.hostname.endsWith(".googleapis.com")
    ) ||
    u.username ||
    u.password
  )
    throw new Error("Invalid GCS HTTPS session.");
  return u.href;
}
async function metadataOrNull(file) {
  try {
    return (await file.getMetadata())[0];
  } catch (e) {
    if (e.code === 404) return null;
    throw e;
  }
}
function verifyRemote(remote, m) {
  if (
    String(remote.size) !== String(m.size) ||
    !A.equal(remote.md5Hash, m.md5) ||
    remote.metadata?.sha256 !== m.sha256
  )
    throw new Error(
      "GCS final integrity differs; preserve the local copy and inspect the object.",
    );
}
// One bounded chunk per call. Session probing handles uncertain completion after timeout/reboot.
async function uploadStep(
  m,
  c,
  env,
  {
    client = storage(),
    fetcher = fetch,
    random = Math.random,
    now = Date.now,
  } = {},
) {
  A.verifyManifest(m, c);
  const stateFile = path.join(S.jobDir(m.id, env), "cloud.json");
  let state = await S.read(stateFile, {});
  if (state.complete) return state;
  if (state.nextAttempt > now()) return state;
  const file = client.bucket(env.RECOVERY_GCS_BUCKET).file(objectName(m));
  try {
    const remote = await metadataOrNull(file);
    if (remote) {
      verifyRemote(remote, m);
      // Manifest is authenticated independently and created only after object verification.
      const manifestFile = file.bucket.file(objectName(m) + ".json");
      await manifestFile
        .save(JSON.stringify(m), {
          resumable: false,
          preconditionOpts: { ifGenerationMatch: 0 },
          timeout: 30000,
        })
        .catch(async (e) => {
          if (e.code !== 412) throw e;
          const [bytes] = await manifestFile.download({ validation: "crc32c" });
          const existing = A.verifyManifest(JSON.parse(bytes), c);
          if (existing.signature !== m.signature)
            throw new Error("Cloud manifest collision.");
        });
      state = {
        complete: true,
        bytes: m.size,
        generation: remote.generation,
        verifiedAt: new Date(now()).toISOString(),
      };
    } else {
      if (!state.uri) {
        const [uri] = await file.createResumableUpload({
          preconditionOpts: { ifGenerationMatch: 0 },
          metadata: {
            contentType: "application/octet-stream",
            metadata: { sha256: m.sha256 },
          },
          timeout: 30000,
        });
        state = { uri: sessionUrl(uri), bytes: 0, attempts: 0 };
        await S.atomic(stateFile, state); // Session URLs are bearer capabilities; private, never status/logs.
      }
      const send = (body, range) =>
        fetcher(sessionUrl(state.uri), {
          method: "PUT",
          body,
          headers: {
            "Content-Length": String(body.length),
            "Content-Range": range,
          },
          signal: AbortSignal.timeout(30000),
          redirect: "error",
        });
      let response = await send(Buffer.alloc(0), `bytes */${m.size}`);
      const expired = (r) => r.status === 404 || r.status === 410;
      if (expired(response)) {
        await response.body?.cancel();
        state = { bytes: 0, attempts: 0 };
        await S.atomic(stateFile, state);
        return state;
      }
      if (
        response.status !== 308 &&
        response.status !== 200 &&
        response.status !== 201
      )
        throw Object.assign(new Error("GCS request failed."), {
          status: response.status,
        });
      if (response.status === 308) {
        const range = response.headers.get("range");
        const offset = range
          ? Number(/^bytes=0-(\d+)$/.exec(range)?.[1]) + 1
          : 0;
        if (!Number.isSafeInteger(offset) || offset < 0 || offset >= m.size)
          throw new Error("Invalid GCS resume offset.");
        await response.body?.cancel();
        const buffer = Buffer.alloc(Math.min(CHUNK, m.size - offset));
        const handle = await fs.promises.open(
          path.join(S.jobDir(m.id, env), "artifact.vbak"),
          "r",
        );
        let count;
        try {
          count = (await handle.read(buffer, 0, buffer.length, offset))
            .bytesRead;
        } finally {
          await handle.close();
        }
        if (count !== buffer.length)
          throw new Error("Local encrypted source changed.");
        response = await send(
          buffer,
          `bytes ${offset}-${offset + count - 1}/${m.size}`,
        );
        if (expired(response)) {
          await response.body?.cancel();
          state = { bytes: 0, attempts: 0 };
          await S.atomic(stateFile, state);
          return state;
        }
        if (![200, 201, 308].includes(response.status))
          throw Object.assign(new Error("GCS request failed."), {
            status: response.status,
          });
        state.bytes =
          response.status === 308
            ? Number(
                /^bytes=0-(\d+)$/.exec(
                  response.headers.get("range") || "",
                )?.[1],
              ) + 1
            : m.size;
        if (!Number.isSafeInteger(state.bytes))
          throw new Error("Invalid GCS progress.");
      }
      await response.body?.cancel();
      state.attempts = 0;
      state.nextAttempt = 0;
      state.error = null;
      // Next step obtains final object metadata and verifies server-computed MD5 and size.
    }
    await S.atomic(stateFile, state);
    return state;
  } catch (e) {
    const attempts = Math.min((state.attempts || 0) + 1, 12);
    state = {
      ...state,
      attempts,
      nextAttempt:
        now() + Math.min(3600000, 1000 * 2 ** attempts * (0.5 + random())),
      error: [401, 403].includes(e.code || e.status)
        ? "Cloud authorization failed; renew ADC on uploader, then retry."
        : "Cloud unavailable or integrity check failed; local copy retained. Check internet, bucket access and status.",
    };
    await S.atomic(stateFile, state);
    return state;
  }
}
async function cloudTick(c, env, dependencies) {
  if (!env.RECOVERY_GCS_BUCKET) {
    const cloud = { state: "disabled", queued: 0 };
    await S.updateStatus({ cloud }, env);
    return cloud;
  }
  const jobs = await S.list(env, c);
  let latest = null,
    pending = [];
  for (const m of jobs) {
    const state = await S.read(
      path.join(S.jobDir(m.id, env), "cloud.json"),
      {},
    );
    if (state.complete) {
      if (S.newer(m, latest)) latest = m;
    } else pending.push(m);
  }
  // Finish an existing session before newer arrivals, even after a worker restart.
  for (let i = 0; i < pending.length; i++) {
    const s = await S.read(
      path.join(S.jobDir(pending[i].id, env), "cloud.json"),
      {},
    );
    if (s.uri) {
      pending.unshift(...pending.splice(i, 1));
      break;
    }
  }
  let state;
  if (pending.length) {
    const m = pending[0]; // Newest first. Object names include lineage; no mutable "latest" object.
    state = await uploadStep(m, c, env, dependencies);
    if (state.complete) {
      if (S.newer(m, latest)) latest = m;
      pending = pending.slice(1);
    }
  }
  const cloud = {
    state: state?.error
      ? "error"
      : pending.length
        ? "uploading"
        : latest
          ? "up-to-date"
          : "offline",
    queued: pending.length,
    bytes: state?.bytes || 0,
    latest: latest
      ? {
          id: latest.id,
          source: latest.source,
          generation: latest.generation,
          sequence: latest.sequence,
          snapshotAt: latest.snapshotAt,
        }
      : null,
    message: state?.error || null,
  };
  await S.updateStatus({ cloud }, env);
  return cloud;
}
async function cloudList(c, env, client = storage()) {
  if (!env.RECOVERY_GCS_BUCKET)
    throw new Error(
      "Cloud is disabled. Configure an approved existing private bucket on the spare.",
    );
  const prefix = `veasna/v1/${c.source}/${c.generation}/`;
  const jobs = [];
  // Paginated streaming listing, no assumptions about object creation-time ordering.
  for await (const file of client
    .bucket(env.RECOVERY_GCS_BUCKET)
    .getFilesStream({ prefix })) {
    if (!file.name.endsWith(".vbak.json")) continue;
    const [meta] = await file.getMetadata();
    if (Number(meta.size) > 1024 * 1024)
      throw new Error("Cloud manifest too large.");
    const [bytes] = await file.download({ validation: "crc32c" });
    const m = A.verifyManifest(JSON.parse(bytes), c);
    if (S.sameHistory(m, c)) jobs.push(m);
  }
  return jobs.sort((a, b) => b.sequence - a.sequence);
}
async function download(m, c, env, client = storage()) {
  A.verifyManifest(m, c);
  if (!S.sameHistory(m, c)) throw new Error("Cloud source history differs.");
  if (await S.read(path.join(S.jobDir(m.id, env), "manifest.json"))) return m;
  const temp = path.join(S.directory(env), "jobs", `.cloud-${m.id}`);
  await fs.promises.mkdir(temp, { recursive: true, mode: 0o700 });
  await S.budget(env, m.size + 65536);
  const local = path.join(temp, "artifact.vbak");
  try {
    await pipeline(
      client
        .bucket(env.RECOVERY_GCS_BUCKET)
        .file(objectName(m))
        .createReadStream({ validation: "crc32c" }),
      A.limit(m.size),
      fs.createWriteStream(local, { mode: 0o600 }),
    );
    await A.decrypt(local, null, m, c);
    const handle = await fs.promises.open(local, "r");
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
    await S.atomic(path.join(temp, "manifest.json"), m);
    await S.durableRename(temp, S.jobDir(m.id, env));
    return m;
  } finally {
    await fs.promises.rm(temp, { recursive: true, force: true });
  }
}
module.exports = {
  CHUNK,
  objectName,
  sessionUrl,
  verifyRemote,
  uploadStep,
  cloudTick,
  cloudList,
  download,
};
