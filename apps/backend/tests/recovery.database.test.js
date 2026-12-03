// Self-contained disposable cluster, NEVER loads apps/backend/.env or uses clinic DB settings.
// RUN_RECOVERY_DB_TESTS=1 PG_BIN=/path/to/bin npm test --workspace apps/backend -- --runInBand tests/recovery.database.test.js
const fs = require("fs").promises;
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const net = require("net");
const { execFile } = require("child_process");
const { promisify } = require("util");
const exec = promisify(execFile);
const S = require("../recovery/store");
const P = require("../recovery/snapshot");
const R = require("../recovery/restore");
const T = require("../recovery/transport");
const A = require("../recovery/artifact");
const C = require("../recovery/cloud");
const bcrypt = require("bcrypt");
jest.mock("../config/db", () => ({
  query: jest.fn(),
  comparePassword: (a, b) => require("bcrypt").compare(a, b),
  pool: { connect: jest.fn() },
}));
const appDb = require("../config/db");
async function clinicApi(db) {
  appDb.query.mockImplementation((...args) => db.query(...args));
  const express = require("express"),
    app = express();
  app.use(express.json());
  app.use("/api", require("../routes/api"));
  return app;
}

const tool = (name) => require("../utils/backup").findPgTool(name, process.env);
const suite =
  process.env.RUN_RECOVERY_DB_TESTS === "1" ? describe : describe.skip;
jest.setTimeout(120000);
suite("real portable PostgreSQL recovery, synthetic data only", () => {
  let root, env, primary, spare, source, keyId, backup;
  beforeAll(async () => {
    root = await fs.mkdtemp(
      path.join(os.tmpdir(), "veasna isolated pg spaces "),
    );
    const port = await new Promise((resolve) => {
      const s = net.createServer();
      s.listen(0, "127.0.0.1", () => {
        const p = s.address().port;
        s.close(() => resolve(p));
      });
    });
    await exec(tool("initdb"), [
      "-D",
      path.join(root, "pg"),
      "--auth=trust",
      "--username=recovery_test",
      "--encoding=UTF8",
      "--no-locale",
    ]);
    await fs.appendFile(
      path.join(root, "pg", "postgresql.conf"),
      `\nlisten_addresses='127.0.0.1'\nport=${port}\n` +
        (process.platform === "win32"
          ? ""
          : `unix_socket_directories='${root.replace(/'/g, "''")}'\n`),
    );
    await exec(tool("pg_ctl"), [
      "-D",
      path.join(root, "pg"),
      "-l",
      path.join(root, "postgres.log"),
      "-w",
      "start",
    ]);
    env = {
      DB_HOST: "127.0.0.1",
      DB_PORT: String(port),
      DB_USER: "recovery_test",
      DB_PASSWORD: "",
      DB_NAME: "synthetic_primary",
      PG_BIN: process.env.PG_BIN,
      RECOVERY_DIR: path.join(root, "primary recovery"),
      RECOVERY_ENABLED: "true",
    };
    await P.pg("createdb", [env.DB_NAME], env).done;
    primary = await P.clientFor(env);
    await primary.query(
      await fs.readFile(path.join(__dirname, "../db_setup.sql"), "utf8"),
    );
    const hash = await bcrypt.hash("synthetic-only-password", 4);
    await primary.query(
      "INSERT INTO users(username,password_hash,role)VALUES('test-admin',$1,'admin')",
      [hash],
    );
    await primary.query(
      "INSERT INTO users(username,password_hash,role,screening_date,last_updated_by) VALUES('test-day',$1,'user','2026-11-30',1)",
      [hash],
    );
    await primary.query(
      "INSERT INTO patients(english_name,sex,last_updated_by,last_updated_at)VALUES('Synthetic only','F',2,'2026-11-29 03:00:00')",
    );
    await primary.query(
      "INSERT INTO visits(patient_id,queue_no,visit_date,last_updated_by)VALUES(1,'1','2026-11-30',2)",
    );
    await primary.query(
      "INSERT INTO visit_stations(visit_id,station,position,last_updated_by)VALUES(1,'triage',1,2)",
    );
    await primary.query(
      "INSERT INTO form_options(list_key,items,last_updated_by)VALUES('synthetic','[]',2)",
    );
    keyId = crypto.randomUUID();
    source = {
      role: "primary",
      installation: crypto.randomUUID(),
      source: crypto.randomUUID(),
      generation: crypto.randomUUID(),
      keyId,
      keys: { [keyId]: crypto.randomBytes(32).toString("hex") },
      pairSecret: crypto.randomBytes(32).toString("hex"),
    };
    await S.saveConfig(source, env);
    spare = {
      ...env,
      DB_NAME: "postgres",
      RECOVERY_DIR: path.join(root, "spare recovery"),
    };
    await S.saveConfig(
      { ...source, role: "standby", installation: crypto.randomUUID() },
      spare,
    );
  });
  afterAll(async () => {
    await primary?.end();
    if (root) {
      await exec(tool("pg_ctl"), [
        "-D",
        path.join(root, "pg"),
        "-m",
        "immediate",
        "-w",
        "stop",
      ]).catch(() => {});
      await fs.rm(root, { recursive: true, force: true });
    }
  });
  test("concurrent jobs bounded; linked tables, accounts/hashes, audit metadata, schema/trigger and sequences restore without seeding", async () => {
    const results = await Promise.allSettled([
      P.snapshot(env),
      P.snapshot(env),
    ]);
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    backup = results.find((x) => x.status === "fulfilled").value;
    expect(await S.list(env, source)).toHaveLength(1);
    console.log(
      "SYNTHETIC MEASUREMENT",
      JSON.stringify({
        encryptedBytes: backup.size,
        durationMs: backup.durationMs,
        tableCount: Object.keys(backup.metadata.inventory.counts).length,
        postgres: backup.metadata.postgresVersion,
      }),
    );
    const server = T.serve(source, env);
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    try {
      await T.receive(
        backup,
        source,
        spare,
        `http://127.0.0.1:${server.address().port}`,
      );
    } finally {
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
    }
    const configBefore = await fs.readFile(
      path.join(S.directory(spare), "config.json"),
      "utf8",
    );
    await R.restore(backup.id, spare, { check: true });
    expect(
      await fs.readFile(path.join(S.directory(spare), "config.json"), "utf8"),
    ).toBe(configBefore);
    const prepared = await R.restore(backup.id, spare);
    const db = await P.clientFor(spare, prepared.database);
    try {
      process.env.JWT_SECRET = "synthetic-recovery-test-only";
      const app = await clinicApi(db),
        request = require("supertest");
      const login = await request(app)
        .post("/api/auth/login")
        .send({ username: "test-admin", password: "synthetic-only-password" });
      expect(login.status).toBe(200);
      const token = login.body.token;
      const read = await request(app)
        .get("/api/patient/1")
        .set("Authorization", `Bearer ${token}`);
      expect(read.status).toBe(200);
      expect(read.body.visits).toHaveLength(1);
      const saved = await request(app)
        .put("/api/patient/1")
        .set("Authorization", `Bearer ${token}`)
        .send({
          english_name: "Synthetic only",
          date_of_birth: "2000-01-01",
          sex: "F",
        });
      expect(saved.status).toBe(200);
      // Put audit values back before comparing the exact recovery inventory/checkpoint.
      await db.query(
        "UPDATE patients SET last_updated_at='2026-11-29 03:00:00',last_updated_by=2 WHERE id=1",
      );
      const user = (await db.query("SELECT * FROM users WHERE id=2")).rows[0];
      expect(
        await bcrypt.compare("synthetic-only-password", user.password_hash),
      ).toBe(true);
      expect(user.is_active).toBe(true);
      expect(user.last_updated_by).toBe(1);
      expect(
        (
          await db.query(
            "SELECT last_updated_at::text FROM patients WHERE id=1",
          )
        ).rows[0].last_updated_at,
      ).toBe("2026-11-29 03:00:00");
      const {
        rows: [patient],
      } = await db.query(
        "INSERT INTO patients(english_name,last_updated_by)VALUES('Second synthetic',2)RETURNING id,face_id",
      );
      expect(patient.id).toBe(2);
      expect(patient.face_id).toBe("SEC");
      await db.query(
        "INSERT INTO visits(patient_id,queue_no,visit_date,last_updated_by)VALUES($1,'2','2026-11-30',2)",
        [patient.id],
      );
      await db.query("DELETE FROM patients WHERE id=$1", [patient.id]);
      expect(
        (await db.query("SELECT count(*)::int AS n FROM visits")).rows[0].n,
      ).toBe(1);
    } finally {
      await db.end();
    }
  });
  test("clinical commits succeed during absent spare, invalid cloud auth and snapshot storage failure", async () => {
    await expect(
      P.snapshot({ ...env, RECOVERY_MAX_BYTES: String(1024 * 1024) }),
    ).rejects.toThrow("storage cap");
    await expect(
      P.snapshot({ ...env, RECOVERY_MAX_BYTES: "1" }),
    ).rejects.toThrow("RECOVERY_MAX_BYTES");
    // Google never receives credentials/data in this fault test.
    const client = {
      bucket: () => ({
        file: () => ({
          getMetadata: async () => {
            throw Object.assign(new Error("synthetic denied"), { code: 403 });
          },
        }),
      }),
    };
    const state = await C.uploadStep(backup, source, env, { client });
    expect(state.complete).not.toBe(true);
    expect(state.error).toContain("authorization");
    let resume;
    const slow = jest
      .spyOn(T, "request")
      .mockImplementation(() => new Promise((resolve) => (resume = resolve)));
    const workerConfig = {
      ...source,
      role: "standby",
      primaryUrl: "http://veasna.local:3002",
    };
    const ticking = require("../recovery/worker").tick(workerConfig, spare);
    while (!resume) await new Promise((r) => setImmediate(r));
    const request = require("supertest"),
      app = await clinicApi(primary);
    process.env.JWT_SECRET = "synthetic-recovery-test-only";
    const token = require("jsonwebtoken").sign(
      { id: 1, role: "admin" },
      process.env.JWT_SECRET,
    );
    const save = await request(app)
      .put("/api/patient/1")
      .set("Authorization", `Bearer ${token}`)
      .send({
        english_name: "Saved during failures",
        date_of_birth: "2000-01-01",
        sex: "F",
      });
    expect(save.status).toBe(200);
    resume(null);
    await ticking;
    slow.mockRestore();
    expect(
      (await primary.query("SELECT english_name FROM patients WHERE id=1"))
        .rows[0].english_name,
    ).toBe("Saved during failures");
  });
  test("tamper/failure leaves old database and configuration intact; interrupted promotion resumes only validated database", async () => {
    const beforeDb = (
      await primary.query("SELECT datname FROM pg_database ORDER BY datname")
    ).rows;
    const badId = crypto.randomUUID(),
      badDir = S.jobDir(badId, spare);
    await fs.mkdir(badDir, { recursive: true });
    const metadata = { ...backup.metadata, id: badId, sequence: 999 };
    const digest = await A.encrypt(
      require("stream").Readable.from([
        Buffer.from("synthetic invalid pg dump"),
      ]),
      path.join(badDir, "artifact.vbak"),
      metadata,
      source,
      1000000,
    );
    const badManifest = A.seal(
      { ...backup, ...metadata, metadata, ...digest },
      source,
    );
    await S.atomic(path.join(badDir, "manifest.json"), badManifest);
    await expect(R.restore(badId, spare)).rejects.toThrow("pg_restore failed");
    expect(
      (await primary.query("SELECT datname FROM pg_database ORDER BY datname"))
        .rows,
    ).toEqual(beforeDb);
    const envFile = path.join(root, "spare production.env");
    await fs.writeFile(
      envFile,
      "DB_NAME=old_preserved\nMDNS_NAME=\nRECOVERY_ROLE=standby\nOTHER=keep\n",
      { mode: 0o600 },
    );
    const realAtomic = S.atomic;
    let interrupted = false;
    const spy = jest
      .spyOn(S, "atomic")
      .mockImplementation(async (file, ...rest) => {
        if (file === envFile && !interrupted) {
          interrupted = true;
          throw new Error("Synthetic power failure before environment switch");
        }
        return realAtomic(file, ...rest);
      });
    await expect(
      R.promote(spare, {
        isolated: true,
        authorize: async () => {},
        envFile,
        checkServices: async () => {},
        backupId: backup.id,
        prepare: () => R.restore(backup.id, spare),
      }),
    ).rejects.toThrow("Synthetic power failure");
    spy.mockRestore();
    expect(await fs.readFile(envFile, "utf8")).toContain(
      "DB_NAME=old_preserved",
    );
    expect(() => S.assertCanServe(spare)).toThrow("blocked");
    await R.promote(spare, {
      isolated: true,
      authorize: async () => {},
      envFile,
      checkServices: async () => {},
      backupId: backup.id,
      prepare: () => {
        throw new Error("Resuming must reuse the prepared database");
      },
    });
    expect(await fs.readFile(envFile, "utf8")).toContain("MDNS_NAME=veasna");
    expect(await fs.readFile(envFile, "utf8")).toContain("OTHER=keep");
    const promoted = await S.config(spare);
    expect(promoted.generation).not.toBe(source.generation);
    expect(promoted.role).toBe("primary");
    expect(() =>
      S.assertCanServe({ ...spare, RECOVERY_ROLE: "primary" }),
    ).not.toThrow();
    expect(
      (await primary.query("SELECT count(*)::int AS n FROM patients")).rows[0]
        .n,
    ).toBe(1);
  });
});
