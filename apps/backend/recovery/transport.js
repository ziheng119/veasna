// Machine protocol: HMAC requests (body + nonce + time), signed replies, AEAD artifacts.
// No bearer secrets or plaintext database bytes cross the LAN. Staff HTTP is unchanged.
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { Readable } = require("stream");
const { pipeline } = require("stream/promises");
const S = require("./store");
const A = require("./artifact");
function signature(c, method, url, time, nonce, body, offset = "") {
  return A.mac(
    c.pairSecret,
    [method, url, time, nonce, String(offset), A.mac(c.pairSecret, body)].join(
      "\n",
    ),
  );
}
async function bodyOf(req) {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 128 * 1024) throw new Error("Request too large.");
  }
  return body;
}
function serve(c, env) {
  let streaming = false;
  return http.createServer(
    { requestTimeout: 30000, headersTimeout: 10000 },
    async (req, res) => {
      try {
        const body = await bodyOf(req);
        const time = req.headers["x-time"],
          nonce = req.headers["x-nonce"];
        if (
          !/^[a-f0-9]{32}$/.test(nonce || "") ||
          !Number.isFinite(Number(time)) ||
          Math.abs(Date.now() - Number(time)) > 60000 ||
          !A.equal(
            req.headers["x-signature"],
            signature(
              c,
              req.method,
              req.url,
              time,
              nonce,
              body,
              req.headers["x-offset"] || "",
            ),
          )
        ) {
          res.writeHead(401).end();
          return;
        }
        // Persist used nonces before processing, including after listener/process restart.
        await S.lock("nonces", env, async () => {
          const file = path.join(S.directory(env), "nonces.json");
          const used = (await S.read(file, [])).filter(
            (x) => Date.now() - x.at < 120000,
          );
          if (used.some((x) => x.nonce === nonce))
            throw new Error("Replay refused.");
          if (used.length > 2048)
            throw new Error("Machine request limit reached.");
          await S.atomic(file, [...used, { nonce, at: Date.now() }]);
        });
        const reply = (value, code = 200) => {
          const text = JSON.stringify(value);
          res
            .writeHead(code, {
              "Content-Type": "application/json",
              "Cache-Control": "no-store",
              "X-Reply-Signature": A.mac(c.pairSecret, nonce + "\n" + text),
            })
            .end(text);
        };
        if (req.method === "GET" && req.url === "/catalog") {
          return reply({
            source: c.source,
            generation: c.generation,
            jobs: (await S.list(env, c)).slice(0, 256),
          });
        }
        if (req.method === "POST" && req.url === "/report") {
          const report = JSON.parse(body);
          let spare = (await S.status(env)).spare;
          if (report.verified) {
            const m = await S.read(
              path.join(S.jobDir(report.verified.id, env), "manifest.json"),
            );
            if (
              !m ||
              !S.sameHistory(m, c) ||
              m.sha256 !== report.verified.sha256
            )
              throw new Error("Unknown backup acknowledgment.");
            await S.atomic(path.join(S.jobDir(m.id, env), "spare.json"), {
              at: new Date().toISOString(),
            });
            if (S.newer(m, spare))
              spare = {
                id: m.id,
                source: m.source,
                generation: m.generation,
                sequence: m.sequence,
                snapshotAt: m.snapshotAt,
              };
          }
          // Never accept a claimed recovery point unless it names an authenticated local job.
          let cloud = {
            state: [
              "disabled",
              "offline",
              "uploading",
              "up-to-date",
              "error",
            ].includes(report.cloud?.state)
              ? report.cloud.state
              : "error",
            queued: Number(report.cloud?.queued) || 0,
            bytes: Number(report.cloud?.bytes) || 0,
          };
          if (report.cloud?.latest) {
            const m = await S.read(
              path.join(S.jobDir(report.cloud.latest.id, env), "manifest.json"),
            );
            if (m && S.sameHistory(m, c))
              cloud.latest = {
                id: m.id,
                source: m.source,
                generation: m.generation,
                sequence: m.sequence,
                snapshotAt: m.snapshotAt,
              };
          }
          const previous = (await S.status(env)).cloud;
          if (previous?.latest && !S.newer(cloud.latest || {}, previous.latest))
            cloud.latest = previous.latest;
          let restoreTest = (await S.status(env)).restoreTest;
          if (report.restoreTest?.id) {
            const tested = await S.read(
              path.join(S.jobDir(report.restoreTest.id, env), "manifest.json"),
            );
            if (
              tested &&
              S.sameHistory(tested, c) &&
              typeof report.restoreTest.passed === "boolean"
            )
              restoreTest = {
                id: tested.id,
                at: report.restoreTest.at,
                passed: report.restoreTest.passed,
                host: "spare",
              };
          }
          await S.updateStatus(
            {
              restoreTest,
              spare,
              spareSeenAt: new Date().toISOString(),
              cloud,
              transferError: null,
            },
            env,
          );
          return reply({ accepted: true });
        }
        const match = /^\/artifact\/([a-f0-9-]+)$/.exec(req.url);
        if (req.method === "GET" && match) {
          const m = await S.read(
            path.join(S.jobDir(match[1], env), "manifest.json"),
          );
          if (!m || !S.sameHistory(m, c))
            return reply({ error: "Unknown artifact." }, 404);
          if (streaming) return reply({ error: "Transfer busy; retry." }, 429);
          const offset = Number(req.headers["x-offset"] || 0);
          if (!Number.isSafeInteger(offset) || offset < 0 || offset >= m.size)
            return reply({ error: "Invalid offset." }, 416);
          streaming = true;
          res.writeHead(offset ? 206 : 200, {
            "Content-Length": m.size - offset,
            "Cache-Control": "no-store",
            "Content-Type": "application/octet-stream",
          });
          res.setTimeout(30000, () => res.destroy());
          try {
            await pipeline(
              fs.createReadStream(
                path.join(S.jobDir(m.id, env), "artifact.vbak"),
                { start: offset },
              ),
              res,
            );
          } finally {
            streaming = false;
          }
          return;
        }
        reply({ error: "Unknown machine endpoint." }, 404);
      } catch {
        if (!res.headersSent) res.writeHead(400).end();
        else res.destroy();
      }
    },
  );
}
function addresses(c) {
  return [
    ...new Set(
      [c.primaryUrl || "http://veasna.local:3002", c.fallbackUrl].filter(
        Boolean,
      ),
    ),
  ].map((raw) => {
    const u = new URL(raw);
    if (
      u.protocol !== "http:" ||
      u.username ||
      u.password ||
      (u.pathname !== "/" && u.pathname !== "") ||
      u.search ||
      u.hash
    )
      throw new Error(
        "Primary address must be an HTTP origin, without credentials or a path.",
      );
    return u.origin;
  });
}
async function request(c, url, route, { method = "GET", value, offset } = {}) {
  const time = String(Date.now()),
    nonce = crypto.randomBytes(16).toString("hex");
  const body = value === undefined ? "" : JSON.stringify(value);
  // Bind the requested offset as well as the method/path/body to this one-time request.
  const headers = {
    "X-Time": time,
    "X-Nonce": nonce,
    "X-Signature": signature(c, method, route, time, nonce, body, offset ?? ""),
  };
  if (offset !== undefined) headers["X-Offset"] = String(offset);
  const response = await fetch(url + route, {
    method,
    body: body || undefined,
    headers,
    signal: AbortSignal.timeout(30000),
    redirect: "error",
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(
      "Primary refused transfer; check pairing, clocks, address and worker status.",
    );
  }
  if (route.startsWith("/artifact/")) return response;
  // Authenticate only a bounded reply, even when an unrelated host answers discovery.
  const chunks = [];
  let total = 0;
  for await (const chunk of Readable.fromWeb(response.body)) {
    total += chunk.length;
    if (total > 4 * 1024 * 1024)
      throw new Error("Primary reply exceeds the catalog limit.");
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  if (
    text.length > 16 * 1024 * 1024 ||
    !A.equal(
      response.headers.get("x-reply-signature"),
      A.mac(c.pairSecret, nonce + "\n" + text),
    )
  )
    throw new Error("Primary reply authentication failed.");
  const reply = JSON.parse(text);
  if (
    route === "/catalog" &&
    (reply.source !== c.source || reply.generation !== c.generation)
  )
    throw new Error(
      "Source history differs. Physically verify and re-pair; do not follow this host.",
    );
  return reply;
}
async function receive(m, c, env, url) {
  A.verifyManifest(m, c);
  if (!S.sameHistory(m, c)) throw new Error("Unpaired source history.");
  const final = S.jobDir(m.id, env);
  const existing = await S.read(path.join(final, "manifest.json"));
  if (existing) {
    await A.decrypt(path.join(final, "artifact.vbak"), null, existing, c);
    return existing;
  }
  const temp = path.join(S.directory(env), "jobs", `.receive-${m.id}`);
  await fs.promises.mkdir(temp, { recursive: true, mode: 0o700 });
  const file = path.join(temp, "artifact.vbak");
  let offset = (await fs.promises.stat(file).catch(() => ({ size: 0 }))).size;
  if (offset > m.size) {
    await fs.promises.rm(file);
    offset = 0;
  }
  await S.budget(env, m.size - offset + 65536);
  try {
    if (offset < m.size) {
      const res = await request(c, url, `/artifact/${m.id}`, { offset });
      if (
        Number(res.headers.get("content-length")) !== m.size - offset ||
        (offset && res.status !== 206)
      ) {
        await res.body?.cancel();
        throw new Error("Immutable artifact range differs.");
      }
      // Opened before the first byte arrives: a stream that opened the file itself would drop the
      // bytes buffered while it was opening if the connection failed meanwhile, and a resume would
      // then restart from nothing. With the file already open, what was received is kept.
      const out = await fs.promises.open(file, offset ? "a" : "w", 0o600);
      await pipeline(
        Readable.fromWeb(res.body),
        A.limit(m.size - offset),
        out.createWriteStream(),
      );
    }
    // Full AEAD authentication, not merely a successful download request.
    await A.decrypt(file, null, m, c);
    const h = await fs.promises.open(file, "r");
    try {
      await h.sync();
    } finally {
      await h.close();
    }
    await S.atomic(path.join(temp, "manifest.json"), m);
    await S.durableRename(temp, final);
    return m;
  } catch (e) {
    // Network failures preserve offsets. Invalid complete data is removed so a retry can recover.
    if (
      (await fs.promises.stat(file).catch(() => ({ size: 0 }))).size >= m.size
    )
      await fs.promises.rm(file, { force: true });
    throw e;
  }
}
module.exports = { signature, serve, addresses, request, receive };
