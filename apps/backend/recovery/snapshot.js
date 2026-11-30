const fs = require("fs").promises;
const path = require("path");
const crypto = require("crypto");
const { spawn, execFile } = require("child_process");
const { Client } = require("pg");
const { findPgTool } = require("../utils/backup");
const S = require("./store");
const A = require("./artifact");
const quote = (x) => '"' + x.replace(/"/g, '""') + '"';
const connection = (env, database = env.DB_NAME) => ({
  host: env.DB_HOST,
  port: env.DB_PORT,
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  database,
  connectionTimeoutMillis: 5000,
  statement_timeout: 120000,
});
async function clientFor(env, database) {
  const c = new Client(connection(env, database));
  await c.connect();
  return c;
}
async function codeVersion() {
  const files = (await fs.readdir(path.join(__dirname, "../migrations")))
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const hash = crypto.createHash("sha256");
  for (const f of files) {
    hash.update(f);
    hash.update(await fs.readFile(path.join(__dirname, "../migrations", f)));
  }
  const commit = await new Promise((resolve) =>
    execFile("git", ["rev-parse", "HEAD"], { cwd: S.ROOT }, (e, out) =>
      resolve(e ? "unavailable" : out.trim()),
    ),
  );
  return {
    schemaCode: hash.digest("hex"),
    commit,
    appVersion: require("../package.json").version,
  };
}
// Catalog identifiers, never row values. Counts cover every application table, not only patients.
async function inventory(c) {
  const tables = (
    await c.query(
      "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename",
    )
  ).rows;
  const counts = {};
  for (const { tablename } of tables)
    counts[tablename] = (
      await c.query(
        `SELECT count(*)::text AS n FROM public.${quote(tablename)}`,
      )
    ).rows[0].n;
  const catalog = (
    await c.query(`
    SELECT 'column' AS kind, table_name || '.' || column_name AS name,
      data_type || ':' || udt_name || ':' || is_nullable || ':' || coalesce(column_default,'') AS def
      FROM information_schema.columns WHERE table_schema='public'
    UNION ALL SELECT 'constraint', cl.relname || '.' || co.conname, pg_get_constraintdef(co.oid)
      FROM pg_constraint co JOIN pg_class cl ON cl.oid=co.conrelid JOIN pg_namespace n ON n.oid=cl.relnamespace WHERE n.nspname='public'
    UNION ALL SELECT 'function', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')', pg_get_functiondef(p.oid)
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prokind IN ('f','p')
    UNION ALL SELECT 'trigger', cl.relname || '.' || t.tgname, pg_get_triggerdef(t.oid)
      FROM pg_trigger t JOIN pg_class cl ON cl.oid=t.tgrelid JOIN pg_namespace n ON n.oid=cl.relnamespace WHERE n.nspname='public' AND NOT t.tgisinternal
    UNION ALL SELECT 'index', tablename || '.' || indexname, indexdef FROM pg_indexes WHERE schemaname='public'
    UNION ALL SELECT 'view', viewname, definition FROM pg_views WHERE schemaname='public'
    UNION ALL SELECT 'enum', t.typname, string_agg(e.enumlabel, ',' ORDER BY e.enumsortorder) FROM pg_type t JOIN pg_enum e ON e.enumtypid=t.oid JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' GROUP BY t.typname
    ORDER BY kind, name, def`)
  ).rows;
  // PostgreSQL re-parses varchar-array CHECK expressions into per-element text casts on restore.
  // Canonicalize only that equivalent form; retain all names and other definitions exactly.
  for (const row of catalog)
    row.def = row.def.replace(
      /\(ARRAY\[((?:'(?:[^']|'')*'::character varying(?:, )?)+)\]\)::text\[\]/g,
      (_all, items) =>
        `ARRAY[${items.replace(/('(?:[^']|'')*'::character varying)/g, "($1)::text")}]`,
    );
  return {
    counts,
    catalogHash: crypto
      .createHash("sha256")
      .update(JSON.stringify(catalog))
      .digest("hex"),
  };
}
async function validate(c, expected) {
  const actual = await inventory(c);
  if (JSON.stringify(actual) !== JSON.stringify(expected))
    throw new Error(
      "Restored record counts or schema objects differ; keep the app stopped.",
    );
  const invalid = await c.query(
    "SELECT 1 FROM pg_constraint WHERE connamespace='public'::regnamespace AND NOT convalidated LIMIT 1",
  );
  if (invalid.rowCount)
    throw new Error("Restored database has unvalidated constraints.");
  // Foreign keys are checked by pg_restore while creating constraints, not disabled.
  const sequences = (
    await c.query(`SELECT table_name, column_name, pg_get_serial_sequence(format('%I.%I', table_schema,table_name),column_name) AS seq
    FROM information_schema.columns WHERE table_schema='public' AND (column_default LIKE 'nextval(%' OR is_identity='YES')`)
  ).rows;
  for (const s of sequences) {
    const {
      rows: [v],
    } = await c.query(`SELECT last_value::text, is_called FROM ${s.seq}`);
    const {
      rows: [m],
    } = await c.query(
      `SELECT max(${quote(s.column_name)})::text AS maximum FROM public.${quote(s.table_name)}`,
    );
    // Sequences are not MVCC: concurrent primary writes can advance them beyond this snapshot. That's safe.
    if (
      m.maximum !== null &&
      (BigInt(v.last_value) < BigInt(m.maximum) ||
        (v.last_value === m.maximum && !v.is_called))
    )
      throw new Error("Restored sequence would collide with existing records.");
  }
  await c.query(
    "SELECT p.id FROM patients p JOIN visits v ON v.patient_id=p.id LIMIT 1",
  );
  await c.query(
    "SELECT id, password_hash, role, is_active, last_updated_at, last_updated_by FROM users LIMIT 1",
  );
  return actual;
}
function pg(name, args, env, { stdout = false } = {}) {
  const child = spawn(
    findPgTool(name, env),
    [
      "--host",
      env.DB_HOST || "localhost",
      "--port",
      String(env.DB_PORT || 5432),
      "--username",
      env.DB_USER,
      "--no-password",
      ...args,
    ],
    {
      env: {
        ...process.env,
        ...env,
        PGPASSWORD: env.DB_PASSWORD || "",
        PGCONNECT_TIMEOUT: "10",
      },
      stdio: ["ignore", stdout ? "pipe" : "ignore", "ignore"],
      windowsHide: true,
    },
  );
  const timer = setTimeout(
    () => child.kill(),
    Number(env.RECOVERY_JOB_TIMEOUT_MS) || 15 * 60 * 1000,
  );
  timer.unref();
  const done = new Promise((resolve, reject) => {
    child.on("error", () => {
      clearTimeout(timer);
      reject(
        new Error(`${name} could not start; check PG_BIN and permissions.`),
      );
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      code === 0
        ? resolve()
        : reject(
            new Error(
              `${name} failed; check local PostgreSQL access, tool version, free space and artifact compatibility.`,
            ),
          );
    });
  });
  done.catch(() => {});
  return { child, done };
}
async function snapshot(env = process.env) {
  return S.lock("snapshot", env, async () => {
    S.assertCanServe(env);
    const started = Date.now();
    const c = await S.config(env);
    if (c?.role !== "primary")
      throw new Error("Snapshots require the paired primary role.");
    const jobsDir = path.join(S.directory(env), "jobs");
    for (const name of await fs.readdir(jobsDir).catch((e) => {
      if (e.code === "ENOENT") return [];
      throw e;
    })) {
      if (name.startsWith(".tmp-") && /^[a-f0-9-]{36}$/.test(name.slice(5)))
        await fs.rm(path.join(jobsDir, name), { recursive: true, force: true });
    }
    const remaining = await S.budget(env, 1024 * 1024);
    const id = crypto.randomUUID();
    const temp = path.join(S.directory(env), "jobs", `.tmp-${id}`);
    await fs.mkdir(temp, { recursive: true, mode: 0o700 });
    let db, dump;
    try {
      db = await clientFor(env);
      await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const {
        rows: [point],
      } = await db.query(
        "SELECT pg_export_snapshot() AS snapshot, transaction_timestamp() AS at, current_setting('server_version_num') AS version",
      );
      c.sequence = (c.sequence || 0) + 1;
      await S.saveConfig(c, env); // Reserve before publication; gaps after crashes are intentional.
      const metadata = {
        id,
        source: c.source,
        generation: c.generation,
        sequence: c.sequence,
        snapshotAt: point.at.toISOString(),
        postgresVersion: point.version,
        code: await codeVersion(),
        inventory: await inventory(db),
      };
      dump = pg(
        "pg_dump",
        [
          "--format=custom",
          "--compress=6",
          "--no-owner",
          "--no-acl",
          `--snapshot=${point.snapshot}`,
          env.DB_NAME,
        ],
        env,
        { stdout: true },
      );
      const digest = await A.encrypt(
        dump.child.stdout,
        path.join(temp, "artifact.vbak"),
        metadata,
        c,
        remaining - 128 * 1024,
      );
      await dump.done;
      await db.query("COMMIT");
      const manifest = A.seal(
        {
          format: 1,
          ...metadata,
          metadata,
          keyId: c.keyId,
          ...digest,
          completedAt: new Date().toISOString(),
          durationMs: Date.now() - started,
        },
        c,
      );
      // Re-read all encrypted bytes before publication. Transfer integrity is separate from restore testing.
      await A.decrypt(path.join(temp, "artifact.vbak"), null, manifest, c);
      const h = await fs.open(path.join(temp, "artifact.vbak"), "r");
      try {
        await h.sync();
      } finally {
        await h.close();
      }
      await S.atomic(path.join(temp, "manifest.json"), manifest);
      await S.durableRename(temp, S.jobDir(id, env));
      await S.updateStatus(
        {
          local: {
            id,
            source: c.source,
            generation: c.generation,
            sequence: c.sequence,
            snapshotAt: manifest.snapshotAt,
            completedAt: manifest.completedAt,
            size: manifest.size,
            durationMs: manifest.durationMs,
          },
          snapshotError: null,
        },
        env,
      );
      return manifest;
    } catch (e) {
      if (dump) {
        dump.child.kill();
        await dump.done.catch(() => {});
      }
      await S.updateStatus(
        { snapshotError: { at: new Date().toISOString(), message: e.message } },
        env,
      ).catch(() => {});
      throw e;
    } finally {
      if (db) await db.end();
      await fs.rm(temp, { recursive: true, force: true });
    }
  }).catch(async (e) => {
    if (!e.message.includes("already running"))
      await S.updateStatus(
        {
          snapshotError: {
            at: new Date().toISOString(),
            message:
              "Snapshot failed; check space/cap, PostgreSQL tools and permissions.",
          },
        },
        env,
      ).catch(() => {});
    throw e;
  });
}
module.exports = {
  connection,
  clientFor,
  codeVersion,
  inventory,
  validate,
  pg,
  snapshot,
};
