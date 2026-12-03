// Private, durable state; no clinical server/database imports in the worker.
const fs = require("fs");
const fsp = fs.promises;
const path = require("path");
const crypto = require("crypto");
const ROOT = path.resolve(__dirname, "../../..");
const directory = (env = process.env) =>
  path.resolve(env.RECOVERY_DIR || path.join(ROOT, ".recovery"));
const idPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function assertId(id) {
  if (!idPattern.test(id)) throw new Error("Invalid backup identity.");
  return id;
}
async function read(file, fallback = null) {
  try {
    return JSON.parse(await fsp.readFile(file, "utf8"));
  } catch (e) {
    if (e.code === "ENOENT") return fallback;
    throw new Error(
      "Recovery state is unreadable; preserve it and inspect permissions or corruption.",
    );
  }
}
async function atomic(file, value, mode = 0o600) {
  await fsp.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    const handle = await fsp.open(temp, "wx", mode);
    try {
      await handle.writeFile(
        typeof value === "string" ? value : JSON.stringify(value, null, 2),
      );
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fsp.rename(temp, file);
    // Directory fsync is unsupported on some Windows filesystems.
    if (process.platform !== "win32") {
      const d = await fsp.open(path.dirname(file), "r");
      try {
        await d.sync();
      } finally {
        await d.close();
      }
    }
  } finally {
    await fsp.rm(temp, { force: true });
  }
}

async function durableRename(from, to) {
  await fsp.rename(from, to);
  if (process.platform !== "win32") {
    const d = await fsp.open(path.dirname(to), "r");
    try {
      await d.sync();
    } finally {
      await d.close();
    }
  }
}
const config = (env) => read(path.join(directory(env), "config.json"));
async function saveConfig(c, env) {
  await atomic(path.join(directory(env), "config.json"), c);
}
async function status(env) {
  return read(path.join(directory(env), "status.json"), {});
}
async function updateStatus(patch, env) {
  // All writers use this lock; HTTP heartbeats cannot clobber snapshot completion.
  return lock("status", env, async () => {
    const next = { ...(await status(env)), ...patch };
    await atomic(path.join(directory(env), "status.json"), next);
    return next;
  });
}
function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code !== "ESRCH";
  }
}
async function lock(name, env, action, { waitMs = 0 } = {}) {
  const file = path.join(directory(env), `${name}.lock`);
  const deadline = Date.now() + waitMs;
  await fsp.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  for (let attempt = 0; ; attempt++) {
    try {
      const h = await fsp.open(file, "wx", 0o600);
      try {
        await h.writeFile(JSON.stringify({ pid: process.pid }));
        await h.sync();
      } finally {
        await h.close();
      }
      break;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      const owner = await read(file).catch(() => null);
      if (owner && !pidAlive(owner.pid)) {
        // Serialize stale-lock reclamation; a second contender must re-read ownership
        // rather than deleting a new live lock created after the original owner died.
        let reaper;
        try {
          reaper = await fsp.open(file + ".reap", "wx", 0o600);
        } catch {
          throw new Error(
            `Recovery ${name} lock reclamation is busy; retry or inspect its lock.`,
          );
        }
        try {
          const current = await read(file);
          if (current && !pidAlive(current.pid))
            await fsp.rm(file, { force: true });
        } finally {
          await reaper.close();
          await fsp.rm(file + ".reap", { force: true });
        }
        continue;
      }
      const canWait = name === "status" ? attempt < 200 : Date.now() < deadline;
      if (!canWait)
        throw new Error(
          `Recovery ${name} is already running (or its lock needs operator inspection).`,
        );
      await new Promise((resolve) =>
        setTimeout(resolve, name === "status" ? 25 : 250),
      );
    }
  }
  try {
    return await action();
  } finally {
    await fsp.rm(file, { force: true });
  }
}
function enabled(env = process.env) {
  return env.RECOVERY_ENABLED === "true";
}
function assertCanServe(env = process.env) {
  const dir = directory(env);
  const c = fs.existsSync(path.join(dir, "config.json"))
    ? JSON.parse(fs.readFileSync(path.join(dir, "config.json"), "utf8"))
    : null;
  const journal = fs.existsSync(path.join(dir, "promotion.json"))
    ? JSON.parse(fs.readFileSync(path.join(dir, "promotion.json"), "utf8"))
    : null;
  if (
    env.RECOVERY_ROLE === "standby" ||
    c?.role === "standby" ||
    (journal && journal.phase !== "complete")
  ) {
    throw new Error(
      "Standby or unfinished promotion: clinic services are blocked. Use npm run recovery -- status / promote.",
    );
  }
}
async function bytesUsed(dir) {
  let total = 0;
  for (const entry of await fsp
    .readdir(dir, { withFileTypes: true })
    .catch((e) => {
      if (e.code === "ENOENT") return [];
      throw e;
    })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) total += await bytesUsed(file);
    else total += (await fsp.lstat(file)).size;
  }
  return total;
}
const capBytes = (env) => {
  const cap = Number(env.RECOVERY_MAX_BYTES || 20 * 1024 ** 3);
  if (!Number.isSafeInteger(cap) || cap < 1024 * 1024)
    throw new Error("RECOVERY_MAX_BYTES must be an integer of at least 1 MiB.");
  return cap;
};
async function budget(env, required = 1) {
  const remaining = capBytes(env) - (await bytesUsed(directory(env)));
  if (remaining < required)
    throw new Error(
      "Recovery storage cap reached. Preserve protected copies; approve archival/retention or increase RECOVERY_MAX_BYTES.",
    );
  return remaining;
}
const jobDir = (id, env) => path.join(directory(env), "jobs", assertId(id));
const sameHistory = (m, c) =>
  m.source === c.source && m.generation === c.generation;
const newer = (a, b) =>
  !b ||
  (a.source === b.source &&
    a.generation === b.generation &&
    a.sequence > b.sequence);
async function list(env, c) {
  const dir = path.join(directory(env), "jobs");
  const files = await fsp.readdir(dir).catch((e) => {
    if (e.code === "ENOENT") return [];
    throw e;
  });
  const jobs = [];
  for (const id of files.filter((x) => idPattern.test(x))) {
    const m = await read(path.join(dir, id, "manifest.json"));
    if (m && (!c || sameHistory(m, c))) jobs.push(m);
  }
  return jobs.sort((a, b) => b.sequence - a.sequence);
}
module.exports = {
  ROOT,
  directory,
  assertId,
  read,
  atomic,
  durableRename,
  config,
  saveConfig,
  status,
  updateStatus,
  lock,
  enabled,
  assertCanServe,
  bytesUsed,
  budget,
  capBytes,
  jobDir,
  sameHistory,
  newer,
  list,
};
