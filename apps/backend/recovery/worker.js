const fs = require("fs").promises;
const path = require("path");
const S = require("./store");
const T = require("./transport");
const C = require("./cloud");
async function tick(c, env) {
  let url, catalog;
  for (const address of T.addresses(c)) {
    try {
      catalog = await T.request(c, address, "/catalog");
      url = address;
      break;
    } catch {
      /* fallback still requires identical pinned source/authentication */
    }
  }
  try {
    if (catalog) {
      // Resume one pending artifact before taking the newest, so long transfers cannot starve.
      let jobs = catalog.jobs;
      const pending = await S.read(
        path.join(S.directory(env), "receiving.json"),
      );
      if (pending) jobs = [pending, ...jobs.filter((m) => m.id !== pending.id)];
      let verified;
      for (const m of jobs) {
        const existing = await S.read(
          path.join(S.jobDir(m.id, env), "manifest.json"),
        );
        if (existing) {
          verified ||= existing;
          continue;
        }
        await S.atomic(path.join(S.directory(env), "receiving.json"), m);
        try {
          verified = await T.receive(m, c, env, url);
          await fs.rm(path.join(S.directory(env), "receiving.json"), {
            force: true,
          });
          const local = (await S.status(env)).local;
          await S.updateStatus(
            {
              ...(S.newer(m, local)
                ? {
                    local: {
                      id: m.id,
                      source: m.source,
                      generation: m.generation,
                      sequence: m.sequence,
                      snapshotAt: m.snapshotAt,
                      completedAt: m.completedAt,
                      size: m.size,
                    },
                  }
                : {}),
              receiveError: null,
            },
            env,
          );
        } catch {
          await S.updateStatus(
            {
              receiveError:
                "LAN copy interrupted or storage unavailable. Progress retained; check space, clocks and connection.",
            },
            env,
          );
        }
        break; // Bound work; next pass continues the queue.
      }
      const report = {
        restoreTest: (await S.status(env)).restoreTest,
        cloud: (await S.status(env)).cloud || { state: "disabled" },
        ...(verified
          ? { verified: { id: verified.id, sha256: verified.sha256 } }
          : {}),
      };
      await T.request(c, url, "/report", { method: "POST", value: report });
      await S.updateStatus({ primarySeenAt: new Date().toISOString() }, env);
    } else
      await S.updateStatus(
        {
          receiveError:
            "Primary disconnected or pairing differs. Existing copies remain usable; check power, LAN, clock and verified fallback.",
        },
        env,
      );
  } catch {
    await S.updateStatus(
      {
        receiveError:
          "Primary report failed; copies retained. Check LAN/pairing and retry.",
      },
      env,
    );
  }
  // Run even when the primary is gone. Google failures never block the next LAN receive.
  await C.cloudTick(c, env);
}
async function start(env = process.env) {
  return S.lock("worker", env, async () => {
    const c = await S.config(env);
    if (c?.role === "primary" || env.RECOVERY_ROLE === "primary")
      throw new Error(
        "This laptop is configured as the active host. Run clinic-backup on the spare laptop.",
      );
    if (c?.role !== "standby")
      throw new Error(
        "Pair this laptop first: npm run clinic-backup -- --file PATH_TO_PRIVATE_BUNDLE",
      );
    const stopFile = path.join(S.directory(env), "stop");
    await fs.rm(stopFile, { force: true });
    let stopping = false;
    const stop = () => {
      stopping = true;
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    console.log(
      "Backup-only spare running. Ctrl+C or recovery stop ends it; clinical services are not started.",
    );
    try {
      while (!stopping) {
        if (
          await fs.stat(stopFile).then(
            () => true,
            () => false,
          )
        )
          break;
        await S.updateStatus({ workerSeenAt: new Date().toISOString() }, env);
        try {
          await tick(c, env);
        } catch {
          await S.updateStatus(
            {
              receiveError:
                "Worker operation failed; check local space, permissions, pairing and status.",
            },
            env,
          ).catch(() => {});
        }
        for (let i = 0; i < 15 && !stopping; i++) {
          if (
            await fs.stat(stopFile).then(
              () => true,
              () => false,
            )
          ) {
            stopping = true;
            break;
          }
          await new Promise((r) => setTimeout(r, 1000));
        }
      }
    } finally {
      process.off("SIGINT", stop);
      process.off("SIGTERM", stop);
      await fs.rm(stopFile, { force: true });
    }
  });
}
module.exports = { tick, start };
