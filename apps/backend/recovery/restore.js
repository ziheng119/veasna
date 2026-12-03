const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const net = require("net");
const S = require("./store");
const A = require("./artifact");
const P = require("./snapshot");
const ENV_FILE = path.join(__dirname, "../.env.production");
function editEnv(text, values) {
  for (const [key, value] of Object.entries(values)) {
    if (!/^[a-zA-Z0-9_]*$/.test(String(value)))
      throw new Error("Unsafe recovery configuration value.");
    // dotenv supports export and spaces; replace every active assignment, preserving unrelated values.
    const pattern = new RegExp(`^(?:export\\s+)?${key}\\s*=.*$`, "gm");
    text = pattern.test(text)
      ? text.replace(pattern, `${key}=${value}`)
      : text.replace(/\n?$/, "\n") + `${key}=${value}\n`;
  }
  return text;
}
async function writeEnvironment(values, file = ENV_FILE) {
  const text = await fs.promises.readFile(file, "utf8").catch((e) => {
    if (e.code === "ENOENT") return "";
    throw e;
  });
  const mode =
    (await fs.promises.stat(file).catch(() => ({ mode: 0o600 }))).mode & 0o777;
  await S.atomic(file, editEnv(text, values), mode);
}
async function restore(id, env, { check = false } = {}) {
  return S.lock("restore", env, async () => {
    const c = await S.config(env);
    const m = await S.read(path.join(S.jobDir(id, env), "manifest.json"));
    if (!m || !S.sameHistory(m, c))
      throw new Error("No completed backup from the paired history.");
    A.verifyManifest(m, c);
    const code = await P.codeVersion();
    if (m.metadata.code.schemaCode !== code.schemaCode)
      throw new Error(
        "Migration files differ. Install the source-compatible application before restoring.",
      );
    const admin = await P.clientFor(env, "postgres");
    try {
      const v = (await admin.query("SHOW server_version_num")).rows[0]
        .server_version_num;
      if (
        Math.floor(Number(v) / 10000) !==
        Math.floor(Number(m.metadata.postgresVersion) / 10000)
      )
        throw new Error(
          "Use matching PostgreSQL major versions for this verified recovery workflow.",
        );
    } finally {
      await admin.end();
    }
    const database = `veasna_recovery_${crypto.randomBytes(12).toString("hex")}`;
    // A prior power loss can leave private plaintext staging. No protected backup lives here.
    for (const name of await fs.promises.readdir(S.directory(env)))
      if (/^restore-[a-zA-Z0-9]{6}$/.test(name))
        await fs.promises.rm(path.join(S.directory(env), name), {
          recursive: true,
          force: true,
        });
    const staging = await fs.promises.mkdtemp(
      path.join(S.directory(env), "restore-"),
    );
    await fs.promises.chmod(staging, 0o700);
    const plain = path.join(staging, "private.dump");
    let created = false,
      keep = false;
    try {
      // Plaintext expands to at most encrypted size plus overhead. Reserve storage for staging.
      await S.budget(env, m.size + 65536);
      await A.decrypt(
        path.join(S.jobDir(id, env), "artifact.vbak"),
        plain,
        m,
        c,
      );
      await P.pg("createdb", ["--template=template0", database], env).done;
      created = true;
      await P.pg(
        "pg_restore",
        [
          "--no-owner",
          "--no-acl",
          "--exit-on-error",
          "--single-transaction",
          `--dbname=${database}`,
          plain,
        ],
        env,
      ).done;
      const db = await P.clientFor(env, database);
      try {
        await db.query("BEGIN READ ONLY");
        await P.validate(db, m.metadata.inventory);
        await db.query("COMMIT");
      } finally {
        await db.end();
      }
      const result = {
        id,
        database,
        source: m.source,
        generation: m.generation,
        sequence: m.sequence,
        snapshotAt: m.snapshotAt,
        verifiedAt: new Date().toISOString(),
        sha256: m.sha256,
      };
      await S.atomic(path.join(S.jobDir(id, env), "restore-test.json"), {
        at: result.verifiedAt,
        passed: true,
      });
      await S.updateStatus(
        { restoreTest: { id, at: result.verifiedAt, passed: true } },
        env,
      );
      if (!check) {
        await S.atomic(path.join(S.directory(env), "prepared.json"), result);
        keep = true;
      }
      return result;
    } catch (e) {
      await S.updateStatus(
        { restoreTest: { id, at: new Date().toISOString(), passed: false } },
        env,
      ).catch(() => {});
      throw new Error(
        `Restore failed; old database and active configuration unchanged. ${e.message}`,
      );
    } finally {
      await fs.promises.rm(staging, { recursive: true, force: true });
      if (created && !keep) {
        try {
          await P.pg("dropdb", [database], env).done;
        } catch {
          throw new Error(
            `Temporary restore database ${database} could not be removed. Configuration unchanged; inspect it locally.`,
          );
        }
      }
    }
  });
}
async function portsIdle() {
  for (const port of [3000, 3001]) {
    const active = await new Promise((resolve) => {
      const socket = net.connect({ host: "127.0.0.1", port });
      socket.setTimeout(1000);
      socket.once("connect", () => {
        socket.destroy();
        resolve(true);
      });
      socket.once("error", () => resolve(false));
      socket.once("timeout", () => {
        socket.destroy();
        resolve(true);
      });
    });
    if (active)
      throw new Error(
        "Stop local clinic services on ports 3000/3001 before promotion.",
      );
  }
}
async function promote(
  env,
  {
    isolated = false,
    authorize,
    envFile = ENV_FILE,
    checkServices = portsIdle,
    prepare,
    backupId,
    waitForWorkerMs = 0,
  } = {},
) {
  if (!isolated)
    throw new Error(
      "Physically power off or isolate the former host, then supply --former-host-isolated. Ping/mDNS is not fencing.",
    );
  return S.lock(
    "worker",
    env,
    async () => {
      await checkServices();
      const dir = S.directory(env),
        c = await S.config(env);
      let journal = await S.read(path.join(dir, "promotion.json"));
      if (journal?.phase === "complete")
        throw new Error(
          "Promotion already completed. Start npm run clinic; keep the former host isolated.",
        );
      if (journal && backupId && journal.prepared.id !== backupId)
        throw new Error(
          "A different backup is already being promoted. Run clinic-takeover again to review it.",
        );
      if (!journal && c?.role !== "standby")
        throw new Error("Promotion requires the intended standby history.");
      // A takeover can restore while holding the worker lock. Use that exact result
      // even if another operator prepares a different backup before the switch.
      const restored = !journal && prepare ? await prepare() : null;
      return S.lock("restore", env, async () => {
        const prepared =
          journal?.prepared ||
          restored ||
          (await S.read(path.join(dir, "prepared.json")));
        if (!prepared)
          throw new Error(
            "Run recovery restore --id ID first. No verified database is prepared.",
          );
        const m = await S.read(
          path.join(S.jobDir(prepared.id, env), "manifest.json"),
        );
        A.verifyManifest(m, c);
        if (m.sha256 !== prepared.sha256)
          throw new Error("Prepared artifact differs. Repeat restore.");
        if (!journal && !S.sameHistory(m, c))
          throw new Error("Promotion requires the intended standby history.");
        if ((await P.codeVersion()).schemaCode !== m.metadata.code.schemaCode)
          throw new Error(
            "Application changed after restore; repeat with compatible code.",
          );
        const db = await P.clientFor(env, prepared.database);
        try {
          await db.query("BEGIN READ ONLY");
          await P.validate(db, m.metadata.inventory);
          await db.query("COMMIT");
          await authorize(db);
        } finally {
          await db.end();
        }
        const current = await fs.promises
          .readFile(envFile, "utf8")
          .catch((e) => {
            if (e.code === "ENOENT") return "";
            throw e;
          });
        if (!journal) {
          const nextConfig = {
            ...c,
            role: "primary",
            source: c.installation,
            generation: crypto.randomUUID(),
            sequence: 0,
            pairSecret: crypto.randomBytes(32).toString("hex"),
            previousHistory: {
              source: prepared.source,
              generation: prepared.generation,
              id: prepared.id,
            },
          };
          delete nextConfig.primaryUrl;
          delete nextConfig.fallbackUrl;
          journal = {
            phase: "switching",
            prepared,
            oldEnv: current,
            newEnv: editEnv(current, {
              DB_NAME: prepared.database,
              RECOVERY_ROLE: "primary",
              RECOVERY_ENABLED: "true",
              MDNS_NAME: "veasna",
            }),
            nextConfig,
            mode:
              (await fs.promises.stat(envFile).catch(() => ({ mode: 0o600 })))
                .mode & 0o777,
          };
          await S.atomic(path.join(dir, "promotion.json"), journal);
        }
        // Resume only our own interrupted switch. Do not silently overwrite later operator edits.
        if (current !== journal.oldEnv && current !== journal.newEnv)
          throw new Error(
            "Production environment changed during promotion. Preserve the journal and resolve the edit before resuming.",
          );
        await S.saveConfig(journal.nextConfig, env);
        await S.atomic(envFile, journal.newEnv, journal.mode);
        await S.updateStatus(
          {
            local: null,
            spare: null,
            spareSeenAt: null,
            cloud: { state: "disabled", queued: 0 },
            promotion: {
              at: new Date().toISOString(),
              database: prepared.database,
            },
          },
          env,
        );
        await S.atomic(path.join(dir, "promotion.json"), {
          ...journal,
          phase: "complete",
          completedAt: new Date().toISOString(),
        });
        return prepared;
      });
    },
    { waitMs: waitForWorkerMs },
  );
}
module.exports = {
  editEnv,
  writeEnvironment,
  restore,
  promote,
  portsIdle,
  ENV_FILE,
};
