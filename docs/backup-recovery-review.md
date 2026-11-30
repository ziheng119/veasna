# Backup/recovery change review

Prepared locally on 30 November 2026. Branch: `feature/backup-recovery`.
Depends on the still-open setup [PR #35](https://github.com/ziheng119/veasna/pull/35)
(base commit `6655ecf53fae8cc2068103feb19694d566e36152`). No changes were published,
merged or deployed, and no primary configuration or clinic database was changed.

## Implemented behavior

- One opt-in five-minute scheduler; manual backups share its cross-process lock.
  Full consistent PostgreSQL snapshots stream through authenticated encryption.
  Artifacts have random immutable identities, authenticated UTC coverage/compatibility
  metadata and atomic completion. Legacy scheduling/history is preserved when disabled.
- An independently started spare worker receives/resumes authenticated encrypted
  copies, verifies them before acknowledgment and persists progress across restarts.
  The intended source/history is pinned; unrelated mDNS responders are rejected.
- The spare alone owns optional GCS upload jobs, using official Google ADC/storage
  libraries, bounded HTTPS resumable chunks, persisted private sessions, retries,
  final server integrity checks and immutable history-specific object names.
  Cloud download/list/recovery is implemented and tested with synthetic fixtures.
- Admin-only **Backups** page and sanitized CLI status show local, off-primary and
  cloud recovery points separately from restore tests. Backup failures do not
  participate in clinical write transactions or disable saves.
- Restore checks and prepare restore into a NEW local database without starting the
  clinical server. They verify counts for all public tables, schema objects,
  constraints, relationships, accounts/audit columns and sequence safety.
- Manual promotion requires restored admin verification and the operator's explicit
  former-host isolation confirmation. A durable journal guards an interrupted
  switch; production database/role/mDNS values change together in one atomic file
  replacement. A new source/history prevents old-host completion from being selected.
  Standby guards run before backend imports can perform migrations/housekeeping.

## Intentional limits and decisions

No automatic failover/fencing, row replication, record merging, cloud provisioning
or deletion scheduler. The 20 GiB default recovery-folder cap stops new protection
rather than deleting existing recoverable versions. The owner must authorize a
retention/deletion plan and storage sizing before changing that policy. Database
and filesystem overhead need additional free space.

LAN data is encrypted before transfer; the machine protocol authenticates requests,
responses and artifacts over HTTP. It does not hide traffic metadata with TLS.
The existing staff HTTP URL stays unchanged. The private pairing bundle is scoped
to the one designated spare; do not clone it into multiple concurrent uploaders.

Matching PostgreSQL major versions are required for the verified workflow, across
Mac/Windows and CPU architectures. Google client dependencies require Node 22+.
No cloud account, internet or Google SDK authentication is needed for local operation.

The legacy restore CLI now loads production/shared settings consistently and changes
`.env.production` after a successful unchecked restore. It refuses unchecked standby
activation and shell DB_NAME overrides. Existing plaintext `.dump` checks/restores
remain supported. Environment replacement preserves file mode/unrelated values;
Windows directory ACLs require provisioning on the actual machine.

## Verification evidence

- Full backend suite with self-contained recovery database tests enabled: **297
  tests passed, 22 suites passed**; 161 tests in other opt-in database suites remain
  skipped. Those other suites were not pointed at the clinic database.
- Frontend: **274 tests passed, 48 suites passed**. The admin navigation expectation
  now includes Backups; existing page/API permission and realtime tests pass.
- Lint and TypeScript checks passed. Two existing warnings remain in
  `DottedImage.tsx` (effect dependency and ordinary image element).
- Production build passed in a **temporary source copy**, including `/backups`;
  it did not replace the running workspace's production assets or launch a server.
- Real PostgreSQL 18.4 drill created its OWN temporary cluster on a random loopback
  port, loaded synthetic data into all-real application schema, backed up, received,
  restored and removed test databases. Restored password hashes work with the actual
  login route; patient reads/updates and sequence-generated inserts work without
  seeding. A clinical HTTP save succeeded while a worker request was stalled and
  after snapshot-cap/cloud-credential failures.
- Injected invalid authenticated dump failed inside `pg_restore`, cleaned its new
  database and left existing databases/configuration alone. Promotion interruption
  before the environment switch left startup blocked; the same journal resumed
  successfully. The test injects service-idle checks instead of stopping this
  workspace's existing application.
- Encryption tests cover missing/wrong keys, manifest tampering, ciphertext tampering,
  truncation and cleanup. LAN tests use actual loopback HTTP, unauthorized/path
  denial, persisted replay rejection after listener restart, a dropped stream and
  recovery at multiple persisted byte offsets. Signed offset changes are refused.
- GCS fixtures cover multi-chunk offsets, persisted sessions, 410 expiry, credential
  failure, bounded retry/backoff, uncertain final response, integrity mismatch,
  authenticated cloud listing/download and late old-job completion ordering. These
  prove fixture behavior, not real GCS IAM/network execution.
- Measured synthetic snapshot: approximately **85.1 kB, 99–118 ms** across observed
  runs, 21 application tables. This is not a real clinic size or bandwidth forecast.
- `git diff --check`, new documentation file links and CLI status smoke check passed.
  Original lockfile peer metadata values are preserved.
- A live `npm audit` reported **24 advisories** (5 critical, 10 high, 9 moderate), all
  on unchanged pre-existing package versions; none affect newly introduced/upgraded
  versions. This feature does not include unrelated dependency upgrades. Review
  those existing advisories separately before deployment.

Re-run commands and a complete recovery drill are in the
[operator guide](backup-recovery.md#pre-trip-drill-and-measured-evidence).
Local evidence logs: `/tmp/veasna-recovery-final-backend-tests.txt` and
`/tmp/veasna-recovery-audit.json`. The isolated build location is recorded in
`/tmp/veasna-review-build-location.txt`.

## Operator commands

Use the [full Mac/Windows provisioning/configuration guide](backup-recovery.md)
first; it includes exact primary/spare settings, address fallback, key recovery,
cloud credentials, storage failures and old-host return instructions.

```text
# Primary; init/export prompt for the existing administrator.
npm run recovery -- init-primary
npm run recovery -- export-pair --out "/PRIVATE-USB/clinic.veasna-pair.json"
npm run clinic
npm run backup

# Spare; physically carry the private bundle and keep an independent secured copy.
npm run recovery -- pair --file "/PRIVATE-USB/clinic.veasna-pair.json"
npm run recovery -- start
# In another terminal:
npm run recovery -- status
npm run recovery -- cloud-status
npm run recovery -- list
npm run recovery -- stop

# Prepared spare's local PostgreSQL only; does not start clinic services.
npm run db:start
npm run recovery -- restore --id BACKUP-UUID --check
npm run recovery -- restore --id BACKUP-UUID
# Stop worker, physically isolate former host, then authenticate as restored admin:
npm run recovery -- promote --former-host-isolated

# Optional approved cloud recovery, after configuring approved bucket/ADC:
npm run recovery -- cloud-list
npm run recovery -- cloud-download --id BACKUP-UUID
npm run recovery -- restore --id BACKUP-UUID --check
```

The staff URL remains **http://veasna.local:3001**, with a verified/reserved numeric
fallback. A working IP does not prove mDNS; HTTPS and localhost are not staff URLs.

## Required owner decisions and field acceptance

Before enabling real cloud data transfer: authorized project/bucket or explicit
private-bucket creation approval, approved region/location and billing/identity;
independent key-custody/recovery arrangement (never send the key in chat); retention
duration, storage cap and authorized archival/deletion policy.

Still pending: actual Windows startup/ACL/firewall and cross-architecture execution;
actual Deco discovery and takeover from a separate staff device; real USB-tether
internet alongside Deco LAN; whole-host power-loss and physical isolation drill;
real admin pairing/key custody; live approved GCS upload/download/restore using
**encrypted synthetic data first**; return and re-pairing of the old host.

The local feature patch at `/tmp/veasna-backup-recovery.patch` excludes the owner's
pre-existing peer-metadata lockfile edits and the supplied `docs/prompts/` file.
The working tree retains both. The feature implementation is committed locally
for review; the pre-existing lockfile peer edits and supplied prompt remain outside
that commit. Please review this change set and operator drill before authorizing
PR publication or deployment.
