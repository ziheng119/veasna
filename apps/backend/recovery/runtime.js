const S = require("./store");
const { snapshot } = require("./snapshot");
let timer, transfer;
async function start(env = process.env) {
  if (!S.enabled(env)) return;
  const c = await S.config(env);
  if (c?.role !== "primary")
    throw new Error(
      "Recovery enabled but primary is not initialized. Run recovery init-primary.",
    );
  const minutes = Number(env.RECOVERY_INTERVAL_MINUTES || 5);
  if (!(minutes >= 1 && minutes <= 1440))
    throw new Error("RECOVERY_INTERVAL_MINUTES must be between 1 and 1440.");
  transfer = require("./transport").serve(c, env);
  transfer.on("error", () =>
    S.updateStatus(
      {
        transferError:
          "Backup listener unavailable; check port 3002 and firewall, then restart.",
      },
      env,
    ).catch(() => {}),
  );
  transfer.listen(
    Number(env.RECOVERY_PORT || 3002),
    env.RECOVERY_BIND || "0.0.0.0",
  );
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      await snapshot(env);
    } catch {
      console.error(
        "Recovery snapshot failed; inspect admin Backups / recovery status. Clinical saves remain available.",
      );
    } finally {
      busy = false;
    }
  };
  void tick();
  timer = setInterval(tick, minutes * 60000);
  timer.unref();
}
function stop() {
  clearInterval(timer);
  transfer?.close();
}
module.exports = { start, stop };
