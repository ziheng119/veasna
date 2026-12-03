const S = require("./store");
function point(p) {
  if (!p?.snapshotAt) return null;
  return {
    id: p.id,
    source: p.source,
    generation: p.generation,
    sequence: p.sequence,
    snapshotAt: p.snapshotAt,
    ageSeconds: Math.max(
      0,
      Math.floor((Date.now() - Date.parse(p.snapshotAt)) / 1000),
    ),
    size: p.size,
    durationMs: p.durationMs,
  };
}
async function view(env = process.env) {
  const c = await S.config(env),
    s = await S.status(env);
  if (!c)
    return {
      enabled: S.enabled(env),
      role: "unconfigured",
      warnings: [
        S.enabled(env)
          ? "Recovery is enabled but not initialized. Run init-primary/pair; automatic encrypted snapshots are unavailable."
          : "Encrypted recovery is not configured. Legacy local backups do not prove off-device protection.",
      ],
    };
  const spareConnected = Boolean(
    s.spareSeenAt && Date.now() - Date.parse(s.spareSeenAt) < 90000,
  );
  const local = point(s.local),
    spare = point(s.spare);
  const cloud = {
    state: s.cloud?.state || (env.RECOVERY_GCS_BUCKET ? "offline" : "disabled"),
    queued: s.cloud?.queued || 0,
    bytes: s.cloud?.bytes || 0,
    latest: point(s.cloud?.latest),
  };
  if (c.role === "primary" && !spareConnected && cloud.state !== "disabled")
    cloud.state = "offline";
  const usedBytes = await S.bytesUsed(S.directory(env));
  const warnings = [];
  if (
    [s.local, s.spare, s.cloud?.latest].some(
      (p) => p?.snapshotAt && Date.parse(p.snapshotAt) - Date.now() > 60000,
    )
  )
    warnings.push(
      "Backup timestamps are ahead of this host clock. Snapshot age is unreliable; correct clocks and recheck protection.",
    );
  if (usedBytes > S.capBytes(env) * 0.9)
    warnings.push(
      "Recovery storage is above 90% of its cap. Preserve copies and arrange approved archival or more storage before new backups stop.",
    );
  if (!S.enabled(env))
    warnings.push(
      "Encrypted recovery scheduler is disabled. Recorded recovery points will age until it is enabled and restarted.",
    );
  if (c.role === "primary" && !spareConnected)
    warnings.push(
      "Spare disconnected or unpaired. Check power, LAN, clocks and pairing. Saves remain available.",
    );
  if (s.snapshotError)
    warnings.push(
      "Snapshot failed. Check local disk space, storage cap, PostgreSQL tools and directory permissions.",
    );
  if (s.transferError) warnings.push(s.transferError);
  if (c.role === "standby" && s.receiveError) warnings.push(s.receiveError);
  const protectedPoint = c.role === "standby" ? local : spare;
  if (
    !protectedPoint ||
    protectedPoint.ageSeconds >
      Math.max(900, Number(env.RECOVERY_INTERVAL_MINUTES || 5) * 180)
  )
    warnings.push(
      "Off-primary protection is stale or unverified. Changes after the displayed snapshot may be lost if primary storage is lost.",
    );
  if (cloud.state === "error")
    warnings.push(
      "Cloud upload failed. Check uploader internet and Google credentials; local recovery copies are retained.",
    );
  return {
    enabled: S.enabled(env),
    role: c.role,
    source: c.source,
    generation: c.generation,
    local,
    spare: { connected: spareConnected, latest: spare },
    cloud,
    restoreTest: s.restoreTest || null,
    warnings,
    configuration: {
      intervalMinutes: Number(env.RECOVERY_INTERVAL_MINUTES || 5),
      maxBytes: S.capBytes(env),
      usedBytes,
      automaticDeletion: false,
      cloudConfigured: Boolean(env.RECOVERY_GCS_BUCKET),
    },
  };
}
module.exports = { point, view };
