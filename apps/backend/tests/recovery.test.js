const fs = require("fs").promises;
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { Readable } = require("stream");
const http = require("http");
const S = require("../recovery/store");
const A = require("../recovery/artifact");
const T = require("../recovery/transport");
const C = require("../recovery/cloud");
const R = require("../recovery/restore");
let root, env, c;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "veasna recovery spaces "));
  env = { RECOVERY_DIR: root, RECOVERY_ENABLED: "true" };
  const keyId = crypto.randomUUID();
  c = {
    role: "primary",
    installation: crypto.randomUUID(),
    source: crypto.randomUUID(),
    generation: crypto.randomUUID(),
    keyId,
    keys: { [keyId]: crypto.randomBytes(32).toString("hex") },
    pairSecret: crypto.randomBytes(32).toString("hex"),
  };
  await S.saveConfig(c, env);
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});
async function artifact(sequence = 1, bytes = crypto.randomBytes(400000)) {
  const id = crypto.randomUUID(),
    dir = S.jobDir(id, env);
  await fs.mkdir(dir, { recursive: true });
  const metadata = {
    id,
    source: c.source,
    generation: c.generation,
    sequence,
    snapshotAt: "2026-11-30T01:00:00.000Z",
  };
  const digest = await A.encrypt(
    Readable.from([bytes]),
    path.join(dir, "artifact.vbak"),
    metadata,
    c,
    10 ** 7,
  );
  const m = A.seal(
    {
      format: 1,
      ...metadata,
      metadata,
      keyId: c.keyId,
      ...digest,
      completedAt: new Date().toISOString(),
    },
    c,
  );
  await S.atomic(path.join(dir, "manifest.json"), m);
  return m;
}
test("streaming AEAD authenticates contents; wrong/missing keys, tampering and truncation never leave plaintext", async () => {
  const m = await artifact(),
    file = path.join(S.jobDir(m.id, env), "artifact.vbak"),
    out = path.join(root, "clear");
  await A.decrypt(file, out, m, c);
  expect((await fs.stat(out)).size).toBe(400000);
  await fs.rm(out);
  await expect(A.decrypt(file, out, m, { ...c, keys: {} })).rejects.toThrow(
    "Missing recovery key",
  );
  const wrong = {
    ...c,
    keys: { [c.keyId]: crypto.randomBytes(32).toString("hex") },
  };
  await expect(A.decrypt(file, out, m, wrong)).rejects.toThrow(
    "authentication",
  );
  const bytes = await fs.readFile(file);
  bytes[bytes.length - 50] ^= 1;
  await fs.writeFile(file, bytes);
  await expect(A.decrypt(file, out, m, c)).rejects.toThrow("size/hash");
  // Even an authenticated envelope with updated digest cannot bypass GCM authentication.
  const modified = A.seal({ ...m, ...(await A.hashes(file)) }, c);
  await expect(A.decrypt(file, out, modified, c)).rejects.toThrow(
    "authentication/decryption",
  );
  await fs.truncate(file, bytes.length - 7);
  await expect(A.decrypt(file, out, m, c)).rejects.toThrow("size/hash");
  await expect(fs.stat(out)).rejects.toMatchObject({ code: "ENOENT" });
});
test("publication and locks exclude incomplete files and concurrent operations; cap never deletes copies", async () => {
  const m = await artifact();
  await fs.mkdir(path.join(root, "jobs", ".tmp-incomplete"));
  expect((await S.list(env, c)).map((x) => x.id)).toEqual([m.id]);
  let release;
  const first = S.lock(
    "snapshot",
    env,
    () => new Promise((r) => (release = r)),
  );
  while (!release) await new Promise((r) => setImmediate(r));
  await expect(S.lock("snapshot", env, async () => {})).rejects.toThrow(
    "already running",
  );
  release();
  await first;
  await expect(
    S.budget({ ...env, RECOVERY_MAX_BYTES: String(1024 * 1024) }, 1024 * 1024),
  ).rejects.toThrow("storage cap");
  expect(await S.list(env, c)).toHaveLength(1);
});
test("standby and unfinished promotion guard services before DB/migrations; environment edits preserve unrelated settings/mode", async () => {
  await S.saveConfig({ ...c, role: "standby" }, env);
  expect(() => S.assertCanServe(env)).toThrow("blocked");
  await S.saveConfig(c, env);
  await S.atomic(path.join(root, "promotion.json"), { phase: "switching" });
  expect(() => S.assertCanServe(env)).toThrow("blocked");
  const file = path.join(root, ".env.production");
  await fs.writeFile(
    file,
    '# retain\nexport DB_NAME = old\nMDNS_NAME=\nOTHER="abc xyz"\n',
    { mode: 0o640 },
  );
  await R.writeEnvironment({ DB_NAME: "new", MDNS_NAME: "veasna" }, file);
  expect(await fs.readFile(file, "utf8")).toBe(
    '# retain\nDB_NAME=new\nMDNS_NAME=veasna\nOTHER="abc xyz"\n',
  );
  if (process.platform !== "win32")
    expect((await fs.stat(file)).mode & 0o777).toBe(0o640);
  await expect(R.promote(env, {})).rejects.toThrow("Physically");
});
async function listener(server) {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${server.address().port}`;
}
async function close(server) {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
}
test("authenticated LAN: unauthorized/path/replay access denied, interrupted offsets resume, older acknowledgments never move recovery backwards", async () => {
  const old = await artifact(1),
    latest = await artifact(2);
  const server = T.serve(c, env);
  let url = await listener(server);
  const spare = await fs.mkdtemp(path.join(os.tmpdir(), "veasna spare "));
  const spareEnv = { RECOVERY_DIR: spare };
  try {
    expect((await fetch(url + "/catalog")).status).toBe(401);
    await expect(
      T.request({ ...c, pairSecret: "wrong" }, url, "/catalog"),
    ).rejects.toThrow("refused");
    expect((await T.request(c, url, "/catalog")).jobs[0].id).toBe(latest.id);
    await expect(T.request(c, url, "/../../config.json")).rejects.toThrow();
    await expect(
      T.request({ ...c, source: crypto.randomUUID() }, url, "/catalog"),
    ).rejects.toThrow("history differs");
    const nonce = crypto.randomBytes(16).toString("hex"),
      time = String(Date.now());
    const headers = {
      "X-Time": time,
      "X-Nonce": nonce,
      "X-Signature": T.signature(c, "GET", "/catalog", time, nonce, ""),
    };
    expect((await fetch(url + "/catalog", { headers })).status).toBe(200);
    await close(server);
    const restarted = T.serve(c, env);
    url = await listener(restarted);
    try {
      expect((await fetch(url + "/catalog", { headers })).status).toBe(400);
      for (const offset of [1, 65537, latest.size - 1]) {
        const temp = path.join(spare, "jobs", `.receive-${latest.id}`);
        await fs.mkdir(temp, { recursive: true });
        const bytes = await fs.readFile(
          path.join(S.jobDir(latest.id, env), "artifact.vbak"),
        );
        await fs.writeFile(
          path.join(temp, "artifact.vbak"),
          bytes.subarray(0, offset),
        );
        await T.receive(latest, c, spareEnv, url);
        expect(
          await A.hashes(
            path.join(S.jobDir(latest.id, spareEnv), "artifact.vbak"),
          ),
        ).toMatchObject({ sha256: latest.sha256 });
        await fs.rm(S.jobDir(latest.id, spareEnv), { recursive: true });
      }
      for (const m of [latest, old])
        await T.request(c, url, "/report", {
          method: "POST",
          value: {
            verified: { id: m.id, sha256: m.sha256 },
            cloud: { state: "disabled" },
          },
        });
      expect((await S.status(env)).spare.id).toBe(latest.id);
      expect(
        await fs.readFile(path.join(root, "nonces.json"), "utf8"),
      ).not.toContain(c.pairSecret);
    } finally {
      await close(restarted);
    }
  } finally {
    if (server.listening) await close(server);
    await fs.rm(spare, { recursive: true, force: true });
  }
});
function fakeCloud(m) {
  const object = { remote: null };
  const bucket = { file: jest.fn(() => file) };
  const file = {
    bucket,
    getMetadata: jest.fn(async () => {
      if (!object.remote)
        throw Object.assign(new Error("missing"), { code: 404 });
      return [object.remote];
    }),
    createResumableUpload: jest.fn(async () => [
      "https://storage.googleapis.com/upload/private-session",
    ]),
    save: jest.fn(async () => {}),
  };
  return { client: { bucket: () => bucket }, file, object };
}
test("GCS sessions survive restart, probe committed progress, expire safely, back off and verify server-computed integrity before success", async () => {
  const m = await artifact(),
    fake = fakeCloud(m),
    ranges = [];
  let offset = 120000;
  const fetcher = jest.fn(async (_url, opts) => {
    ranges.push(opts.headers["Content-Range"]);
    if (opts.body.length === 0)
      return {
        status: 308,
        headers: new Headers({ range: `bytes=0-${offset - 1}` }),
      };
    offset += opts.body.length;
    return { status: 200, headers: new Headers() };
  });
  let state = await C.uploadStep(
    m,
    c,
    { ...env, RECOVERY_GCS_BUCKET: "synthetic" },
    { client: fake.client, fetcher },
  );
  expect(state.complete).not.toBe(true);
  expect(ranges[1]).toContain(`bytes 120000-${m.size - 1}`);
  const privateState = await S.read(
    path.join(S.jobDir(m.id, env), "cloud.json"),
  );
  expect(privateState.uri).toContain("private-session");
  // A restarted uploader reuses durable state and verifies the object rather than blindly uploading again.
  fake.object.remote = {
    size: String(m.size),
    md5Hash: m.md5,
    generation: "10",
    metadata: { sha256: m.sha256 },
  };
  state = await C.uploadStep(
    m,
    c,
    { ...env, RECOVERY_GCS_BUCKET: "synthetic" },
    { client: fake.client, fetcher },
  );
  expect(state.complete).toBe(true);
  expect(JSON.stringify(state)).not.toContain("private-session");
  const second = await artifact(2),
    expired = fakeCloud(second);
  state = await C.uploadStep(second, c, env, {
    client: expired.client,
    fetcher: async () => ({ status: 410 }),
  });
  expect(state.uri).toBeUndefined();
  state = await C.uploadStep(second, c, env, {
    client: expired.client,
    fetcher: async () => {
      throw new Error("secret session URL must not escape");
    },
    now: () => 1000,
    random: () => 0.5,
  });
  expect(state.error).not.toContain("secret");
  expect(state.nextAttempt).toBeGreaterThan(1000);
  const failed = await C.uploadStep(second, c, env, {
    client: expired.client,
    fetcher,
    now: () => 1001,
  });
  expect(failed.nextAttempt).toBe(state.nextAttempt);
  expired.object.remote = {
    size: String(second.size),
    md5Hash: "wrong",
    metadata: { sha256: second.sha256 },
  };
  state = await C.uploadStep(second, c, env, {
    client: expired.client,
    fetcher,
    now: () => 10 ** 9,
  });
  expect(state.complete).not.toBe(true);
  expect(() => C.sessionUrl("http://storage.googleapis.com/x")).toThrow(
    "HTTPS",
  );
  expect(() => C.sessionUrl("https://attacker.test/")).toThrow("HTTPS");
});
test("operator status is allowlisted and admin permissions protect it; old generations cannot appear newest", async () => {
  const m = await artifact();
  await S.updateStatus(
    {
      local: m,
      secret: c.pairSecret,
      cloud: { state: "error", uri: "SECRET-SESSION", latest: m },
      snapshotError: { message: "credential path" },
    },
    env,
  );
  const text = JSON.stringify(await require("../recovery/status").view(env));
  expect(text).not.toContain("SECRET-SESSION");
  expect(text).not.toContain(c.pairSecret);
  expect(text).not.toContain("credential path");
  expect(
    require("../utils/permissions").canAccessApi(
      "user",
      "GET",
      "/recovery/status",
    ),
  ).toBe(false);
  expect(
    require("../utils/permissions").canAccessApi(
      "admin",
      "GET",
      "/recovery/status",
    ),
  ).toBe(true);
  await artifact(2);
  expect(await S.list(env, { ...c, generation: crypto.randomUUID() })).toEqual(
    [],
  );
});

test("chunk upload uses bounded memory/progress and recovers an uncertain final response", async () => {
  const m = await artifact(1, crypto.randomBytes(C.CHUNK + 400000));
  const fake = fakeCloud(m);
  let committed = 0,
    lost = false;
  const fetcher = async (_url, options) => {
    expect(options.signal).toBeDefined();
    expect(options.body.length).toBeLessThanOrEqual(C.CHUNK);
    if (!options.body.length)
      return {
        status: 308,
        headers: new Headers(
          committed ? { range: `bytes=0-${committed - 1}` } : {},
        ),
      };
    committed += options.body.length;
    if (committed === m.size && !lost) {
      lost = true;
      throw new Error("synthetic lost final response");
    }
    return {
      status: 308,
      headers: new Headers({ range: `bytes=0-${committed - 1}` }),
    };
  };
  let state = await C.uploadStep(m, c, env, {
    client: fake.client,
    fetcher,
    now: () => 1000,
  });
  expect(state.bytes).toBe(C.CHUNK);
  state = await C.uploadStep(m, c, env, {
    client: fake.client,
    fetcher,
    now: () => 2000,
  });
  expect(state.complete).not.toBe(true);
  expect(lost).toBe(true);
  fake.object.remote = {
    size: m.size,
    md5Hash: m.md5,
    generation: "1",
    metadata: { sha256: m.sha256 },
  };
  state = await C.uploadStep(m, c, env, {
    client: fake.client,
    fetcher,
    now: () => 10 ** 9,
  });
  expect(state.complete).toBe(true);
});

test("an actual dropped LAN stream preserves partial progress; unauthenticated altered resume offsets are refused", async () => {
  const m = await artifact(1, crypto.randomBytes(600000));
  const base = T.serve(c, env),
    handler = base.listeners("request")[0];
  base.removeAllListeners("request");
  let cut = true;
  base.on("request", (req, res) => {
    if (cut && req.url.startsWith("/artifact/")) {
      const write = res.write.bind(res);
      let sent = 0;
      res.write = (chunk, ...args) => {
        sent += chunk.length;
        const result = write(chunk, ...args);
        if (sent >= 131072) {
          cut = false;
          setImmediate(() => res.destroy());
        }
        return result;
      };
    }
    void handler(req, res);
  });
  const url = await listener(base),
    spareEnv = { RECOVERY_DIR: path.join(root, "interrupted spare") };
  try {
    await expect(T.receive(m, c, spareEnv, url)).rejects.toThrow();
    const partial = await fs.stat(
      path.join(
        S.directory(spareEnv),
        "jobs",
        `.receive-${m.id}`,
        "artifact.vbak",
      ),
    );
    expect(partial.size).toBeGreaterThan(0);
    expect(partial.size).toBeLessThan(m.size);
    await T.receive(m, c, spareEnv, url);
    expect((await S.list(spareEnv, c))[0].id).toBe(m.id);
    const time = String(Date.now()),
      nonce = crypto.randomBytes(16).toString("hex");
    const response = await fetch(url + `/artifact/${m.id}`, {
      headers: {
        "X-Time": time,
        "X-Nonce": nonce,
        "X-Offset": "17",
        "X-Signature": T.signature(
          c,
          "GET",
          `/artifact/${m.id}`,
          time,
          nonce,
          "",
          0,
        ),
      },
    });
    expect(response.status).toBe(401);
  } finally {
    await close(base);
  }
});

test("cloud catalog/download round trip authenticates encrypted synthetic objects and older completion cannot replace newest", async () => {
  const older = await artifact(1),
    newest = await artifact(2),
    remoteEnv = {
      RECOVERY_DIR: path.join(root, "download destination"),
      RECOVERY_GCS_BUCKET: "synthetic",
    };
  const manifests = [older, newest].map((m) => ({
    name: C.objectName(m) + ".json",
    getMetadata: async () => [{ size: Buffer.byteLength(JSON.stringify(m)) }],
    download: async () => [Buffer.from(JSON.stringify(m))],
  }));
  const bucket = {
    getFilesStream: () => Readable.from(manifests),
    file: (name) => {
      const m = [older, newest].find((x) => C.objectName(x) === name);
      return {
        createReadStream: () =>
          require("fs").createReadStream(
            path.join(S.jobDir(m.id, env), "artifact.vbak"),
          ),
      };
    },
  };
  const client = { bucket: () => bucket };
  const list = await C.cloudList(c, remoteEnv, client);
  expect(list.map((m) => m.id)).toEqual([newest.id, older.id]);
  await C.download(list[0], c, remoteEnv, client);
  expect((await S.list(remoteEnv, c))[0].sha256).toBe(newest.sha256);
  // A late successful old upload must not move the reported cloud recovery point backwards.
  await S.atomic(path.join(S.jobDir(newest.id, env), "cloud.json"), {
    complete: true,
  });
  const fake = fakeCloud(older);
  fake.object.remote = {
    size: older.size,
    md5Hash: older.md5,
    generation: "2",
    metadata: { sha256: older.sha256 },
  };
  const cloud = await C.cloudTick(
    c,
    { ...env, RECOVERY_GCS_BUCKET: "synthetic" },
    { client: fake.client },
  );
  expect(cloud.latest.id).toBe(newest.id);
  expect(
    await fs.stat(path.join(S.jobDir(older.id, env), "artifact.vbak")),
  ).toBeTruthy();
});
