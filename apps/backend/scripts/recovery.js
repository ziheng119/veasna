// Portable production CLI. Never imports server.js, migrations, setup or auto-discharge.
const shellEnv = { ...process.env };
process.env.NODE_ENV = "production";
require("../config/env").loadEnv({ mode: "production" });
const fs = require("fs").promises;
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("node:child_process");
const { Writable } = require("stream");
const { parseArgs } = require("node:util");
const readline = require("readline/promises");
const S = require("../recovery/store");
const P = require("../recovery/snapshot");
const R = require("../recovery/restore");
const args = process.argv.slice(2),
  command = args[0];
function option(name) {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? undefined : args[i + 1];
}
function fileOption(name, value = option(name)) {
  if (!value)
    throw new Error(`Supply --${name} with a private local file path.`);
  return path.resolve(process.env.INIT_CWD || process.cwd(), value);
}
function noShellOverrides() {
  if (
    ["DB_NAME", "MDNS_NAME", "RECOVERY_ROLE", "RECOVERY_ENABLED"].some((k) =>
      Object.hasOwn(shellEnv, k),
    )
  )
    throw new Error(
      "Unset shell DB_NAME, MDNS_NAME, RECOVERY_ROLE and RECOVERY_ENABLED before changing production settings; shell values override files.",
    );
}
async function authorize(db) {
  if (!process.stdin.isTTY)
    throw new Error(
      "Administrator verification requires an interactive operator terminal.",
    );
  let muted = false;
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (!muted) process.stdout.write(chunk);
      done();
    },
  });
  const rl = readline.createInterface({
    input: process.stdin,
    output,
    terminal: true,
  });
  try {
    const username = await rl.question("Existing administrator username: ");
    process.stdout.write("Administrator password (hidden): ");
    muted = true;
    const password = await rl.question("");
    muted = false;
    process.stdout.write("\n");
    const {
      rows: [account],
    } = await db.query(
      "SELECT password_hash FROM users WHERE lower(username)=lower($1) AND role='admin' AND is_active=TRUE",
      [username],
    );
    if (
      !account ||
      !(await require("bcrypt").compare(password, account.password_hash))
    )
      throw new Error("Administrator verification failed.");
  } finally {
    rl.close();
  }
}
async function admin() {
  const db = await P.clientFor(process.env);
  try {
    await authorize(db);
  } finally {
    await db.end();
  }
}
const standbyUsage =
  "First run: npm run clinic-backup -- --file FILE [--primary URL] [--fallback URL]. After pairing: npm run clinic-backup.";
const takeoverUsage =
  "npm run clinic-takeover [-- --id BACKUP-UUID] on the standby laptop with its local PostgreSQL cluster configured.";

async function configureStandby(env) {
  const { values } = parseArgs({
    args: args.slice(1),
    options: {
      file: { type: "string" },
      primary: { type: "string" },
      fallback: { type: "string" },
      "replace-pairing": { type: "boolean" },
      help: { type: "boolean" },
    },
  });
  if (values.help) {
    console.log(standbyUsage);
    return;
  }

  if (Object.hasOwn(values, "file")) {
    await pairStandby(env, values);
    console.log(
      "Paired to the supplied source history. This laptop is configured as a standby.",
    );
  } else if (command === "pair" || Object.keys(values).length > 0) {
    throw new Error(standbyUsage);
  }

  if (command === "start") {
    return require("../recovery/worker").start(env);
  }
  console.log("Run npm run clinic-backup to start the backup worker.");
}

async function pairStandby(env, options) {
  noShellOverrides();
  const bundle = await S.read(fileOption("file", options.file));
  if (!bundle)
    throw new Error("Pairing bundle not found. Check the local file path.");
  if (bundle.format !== 1) throw new Error("Unsupported pairing bundle.");
  S.assertId(bundle.source);
  S.assertId(bundle.generation);
  S.assertId(bundle.keyId);
  require("../recovery/artifact").keys(bundle);
  if (!/^[a-f0-9]{64}$/.test(bundle.pairSecret || ""))
    throw new Error("Invalid machine pairing secret.");

  await S.lock("worker", env, async () => {
    const current = await S.config(env);
    if (current?.role === "primary" || env.RECOVERY_ROLE === "primary")
      throw new Error(
        "This laptop is configured as the active host. Run clinic-backup on the spare laptop.",
      );
    if (current && (current.role !== "standby" || !options["replace-pairing"]))
      throw new Error(
        "Already paired. Run npm run clinic-backup. For a deliberate re-pair, stop the worker and use --replace-pairing with a private bundle.",
      );
    const c = {
      role: "standby",
      installation: current?.installation || crypto.randomUUID(),
      source: bundle.source,
      generation: bundle.generation,
      keyId: bundle.keyId,
      keys: { ...current?.keys, ...bundle.keys },
      pairSecret: bundle.pairSecret,
      primaryUrl: options.primary ?? "http://veasna.local:3002",
      fallbackUrl: options.fallback,
    };
    require("../recovery/transport").addresses(c);
    await S.saveConfig(c, env);
    await fs.rm(path.join(S.directory(env), "receiving.json"), { force: true });
    await R.writeEnvironment({
      RECOVERY_ENABLED: "true",
      RECOVERY_ROLE: "standby",
      MDNS_NAME: "",
    });
    await S.updateStatus(
      {
        local: null,
        spare: null,
        spareSeenAt: null,
        cloud: { state: "disabled" },
        receiveError: null,
        restoreTest: null,
        primarySeenAt: null,
      },
      env,
    );
  });
}

async function takeover(env, id) {
  const dir = S.directory(env);
  const journal = await S.read(path.join(dir, "promotion.json"));
  if (journal?.phase === "complete")
    throw new Error(
      "Takeover already completed. Use npm run clinic to start the active host.",
    );
  const config = await S.config(env);
  if (!journal && config?.role !== "standby")
    throw new Error("Run clinic-takeover on the paired standby laptop.");

  let backup;
  if (journal) {
    backup = journal.prepared;
    if (id && id !== backup.id)
      throw new Error(
        "A takeover is already in progress for a different backup. Omit --id to resume it.",
      );
  } else {
    const completed = await S.list(env, config);
    backup = id
      ? completed.find((candidate) => candidate.id === id)
      : completed[0];
    if (!backup)
      throw new Error(
        "No matching complete local backup from the paired host. Check npm run recovery -- list.",
      );
    require("../recovery/artifact").verifyManifest(backup, config);
  }

  if (!process.stdin.isTTY)
    throw new Error("Takeover requires an interactive operator terminal.");
  console.log(
    `Selected backup ${backup.id}, captured at ${backup.snapshotAt} (UTC).`,
  );
  const confirm = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    const answer = await confirm.question(
      "Power off or disconnect the former host from the clinic network. Once it is isolated, type TAKEOVER to proceed: ",
    );
    if (answer.trim() !== "TAKEOVER") throw new Error("Takeover cancelled.");
  } finally {
    confirm.close();
  }

  await new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [path.join(__dirname, "localPostgres.js"), "start"],
      {
        env,
        stdio: "inherit",
      },
    );
    child.once("error", reject);
    child.once("exit", (code) => {
      if (code === 0) resolve();
      else
        reject(
          new Error("Could not start the standby's local PostgreSQL cluster."),
        );
    });
  });
  await S.atomic(path.join(dir, "stop"), "stop\n");
  console.log("Waiting for the backup worker to release its lock.");
  await R.promote(env, {
    isolated: true,
    authorize,
    backupId: backup.id,
    waitForWorkerMs: 180_000,
    prepare: async () => {
      console.log(`Restoring backup ${backup.id}.`);
      return R.restore(backup.id, env);
    },
  });
}

async function main() {
  const env = process.env,
    dir = S.directory(env);
  if (command === "init-primary") {
    noShellOverrides();
    await admin();
    if (await S.config(env))
      throw new Error(
        "Recovery already initialized. Preserve configuration; use export-pair or rotate-key.",
      );
    const installation = crypto.randomUUID(),
      keyId = crypto.randomUUID();
    await S.saveConfig(
      {
        role: "primary",
        installation,
        source: installation,
        generation: crypto.randomUUID(),
        sequence: 0,
        keyId,
        keys: { [keyId]: crypto.randomBytes(32).toString("hex") },
        pairSecret: crypto.randomBytes(32).toString("hex"),
      },
      env,
    );
    await R.writeEnvironment({
      RECOVERY_ENABLED: "true",
      RECOVERY_ROLE: "primary",
      MDNS_NAME: "veasna",
    });
    console.log(
      "Primary initialized. Export pairing/recovery bundle to independent private storage, then restart npm run clinic.",
    );
    return;
  }
  if (command === "export-pair") {
    await admin();
    const c = await S.config(env);
    if (c?.role !== "primary")
      throw new Error("Export pairing on the primary.");
    const file = fileOption("out");
    // Exclusive creation protects an earlier independent recovery-key copy.
    const h = await fs.open(file, "wx", 0o600);
    try {
      await h.writeFile(
        JSON.stringify(
          {
            format: 1,
            source: c.source,
            generation: c.generation,
            keyId: c.keyId,
            keys: c.keys,
            pairSecret: c.pairSecret,
          },
          null,
          2,
        ),
      );
      await h.sync();
    } finally {
      await h.close();
    }
    console.log(
      "Private pairing/recovery bundle written. Transfer offline to the intended spare; retain an independent secured recovery copy. Never share it in chat.",
    );
    return;
  }
  if (command === "pair" || command === "start") return configureStandby(env);
  if (command === "rotate-key") {
    await admin();
    await S.lock("snapshot", env, async () => {
      const c = await S.config(env);
      if (c?.role !== "primary") throw new Error("Rotate on primary only.");
      c.keyId = crypto.randomUUID();
      c.keys[c.keyId] = crypto.randomBytes(32).toString("hex");
      await S.saveConfig(c, env);
    });
    console.log(
      "Key rotated; old decryption keys retained. Stop spare, export a NEW private bundle and explicitly re-pair it before expecting new protection.",
    );
    return;
  }
  if (command === "snapshot") {
    const m = await P.snapshot(env);
    console.log(
      JSON.stringify({
        id: m.id,
        snapshotAt: m.snapshotAt,
        size: m.size,
        durationMs: m.durationMs,
      }),
    );
    return;
  }
  if (command === "stop") {
    await S.atomic(path.join(dir, "stop"), "stop\n");
    console.log(
      "Stop requested. Worker finishes/cancels its bounded request, then releases its lock.",
    );
    return;
  }
  if (command === "status" || command === "cloud-status") {
    console.log(
      JSON.stringify(await require("../recovery/status").view(env), null, 2),
    );
    return;
  }
  if (command === "list" || command === "cloud-list") {
    const c = await S.config(env);
    if (!c) throw new Error("Pair/init recovery first.");
    const jobs =
      command === "cloud-list"
        ? await require("../recovery/cloud").cloudList(c, env)
        : await S.list(env, c);
    for (const m of jobs) {
      require("../recovery/artifact").verifyManifest(m, c);
      const tested = await S.read(
        path.join(S.jobDir(m.id, env), "restore-test.json"),
      );
      console.log(
        JSON.stringify({
          ...require("../recovery/status").point(m),
          integrity:
            command === "cloud-list"
              ? "authenticated cloud manifest; download required"
              : "authenticated manifest; restore re-verifies artifact",
          restoreTest: tested || "not tested",
        }),
      );
    }
    return;
  }
  if (command === "cloud-download") {
    const c = await S.config(env),
      jobs = await require("../recovery/cloud").cloudList(c, env);
    const m = jobs.find((x) => x.id === option("id"));
    if (!m)
      throw new Error("Choose --id from cloud-list for the pinned history.");
    await S.lock("worker", env, () =>
      require("../recovery/cloud").download(m, c, env),
    );
    console.log(
      "Encrypted cloud copy downloaded and authenticated locally; run restore --check.",
    );
    return;
  }
  if (command === "restore") {
    const id = option("id");
    if (!id) throw new Error("Choose an explicit --id from recovery list.");
    const r = await R.restore(id, env, { check: args.includes("--check") });
    console.log(
      args.includes("--check")
        ? "Restore check passed; temporary database removed. DB_NAME, role and MDNS_NAME unchanged."
        : `Verified new database ${r.database} prepared; active configuration unchanged. Stop spare worker before promote.`,
    );
    return;
  }
  if (command === "takeover" || command === "promote") {
    const takeoverArgs =
      command === "takeover"
        ? parseArgs({
            args: args.slice(1),
            options: { id: { type: "string" }, help: { type: "boolean" } },
          }).values
        : null;
    if (takeoverArgs?.help) {
      console.log(takeoverUsage);
      return;
    }
    noShellOverrides();
    if (takeoverArgs) {
      if (takeoverArgs.id !== undefined) S.assertId(takeoverArgs.id);
      await takeover(env, takeoverArgs.id);
    } else {
      await R.promote(env, {
        isolated: args.includes("--former-host-isolated"),
        authorize,
      });
    }
    console.log(
      "Promotion committed. Former host must remain isolated. Starting the production app; re-pair a new spare to the new history.",
    );
    // Fresh process reloads newly committed production values; do not inherit the old loaded DB_NAME.
    const child = process.env.npm_execpath
      ? spawn(process.execPath, [process.env.npm_execpath, "run", "clinic"], {
          cwd: S.ROOT,
          env: shellEnv,
          stdio: "inherit",
        })
      : spawn(
          process.platform === "win32" ? "npm.cmd" : "npm",
          ["run", "clinic"],
          {
            cwd: S.ROOT,
            env: shellEnv,
            stdio: "inherit",
            shell: process.platform === "win32",
          },
        );
    child.on("error", () => {
      console.error(
        "Promotion is committed; app did not start. Run npm run clinic after resolving local startup.",
      );
      process.exitCode = 1;
    });
    child.on("exit", (code) => {
      process.exitCode = code || 0;
    });
    return;
  }
  console.log(
    "Production recovery commands: init-primary | export-pair --out FILE | pair --file FILE [--primary http://veasna.local:3002] [--fallback http://VERIFIED-IP:3002] [--replace-pairing] | rotate-key | snapshot | start | stop | status | cloud-status | list | cloud-list | cloud-download --id ID | restore --id ID [--check] | promote --former-host-isolated | takeover [--id ID]",
  );
}
main().catch(async (e) => {
  if (typeof e.code === "string" && e.code.startsWith("ERR_PARSE_ARGS_")) {
    console.error(command === "takeover" ? takeoverUsage : standbyUsage);
  } else {
    console.error(
      e.code
        ? "Recovery failed: check local permissions, space, PostgreSQL/network access and configuration."
        : e.message,
    );
  }
  if (command === "promote" || command === "takeover") {
    const journal = await S.read(
      path.join(S.directory(), "promotion.json"),
    ).catch(() => null);
    console.error(
      journal?.phase === "switching"
        ? `Promotion is interrupted. Preserve the private journal, correct the error and run ${command === "takeover" ? "npm run clinic-takeover" : "npm run recovery -- promote --former-host-isolated"} to resume.`
        : "Promotion was not newly committed. Inspect recovery status and preserve the prior databases/configuration before retrying.",
    );
  }
  process.exitCode = 1;
});
