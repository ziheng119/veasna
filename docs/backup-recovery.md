# Backup, spare laptop and manual recovery

This feature depends on the `clinic` and `db:*` commands in
[setup PR #35](https://github.com/ziheng119/veasna/pull/35). Complete the field
checks below before clinic use.

## What is protected

One primary runs PostgreSQL, Express and Next.js. Every five minutes by default,
its backend exports one PostgreSQL repeatable-read snapshot and streams a complete,
compressed custom-format `pg_dump` directly through AES-256-GCM encryption. There
is no plaintext dump staging on the primary. The dump includes tables, accounts
and password hashes, audit fields, functions, triggers, constraints and sequences.
Global PostgreSQL login roles/role passwords and OS configuration are deliberately
not copied: provision the spare's own local database role beforehand.

A separate backup-only worker on the spare fetches encrypted artifacts over the
Deco LAN. Requests and catalog replies use HMAC-SHA256 authentication with a
private pairing secret. Requests bind method, exact path, byte offset, body,
nonce and timestamp; nonces persist across restarts. The recovery key authenticates
manifests and artifact metadata. Separate keys are derived for encryption and
manifest authentication using Node's standard HKDF implementation. Staff do not
install certificates. LAN transport uses HTTP for **already encrypted artifacts**
and signed machine messages; it does not provide TLS traffic-metadata privacy.
Only paired machines can list/download/acknowledge artifacts; PostgreSQL is never
exposed for this transfer. Protect the operator account and paired laptops.

The spare alone owns optional Google Cloud Storage upload jobs. It uses ADC through
the official Google libraries, HTTPS resumable sessions and 8 MiB chunks. Private
session/progress files survive restarts. Each pass probes server-committed offsets;
expired sessions are restarted, uncertain completion is checked by immutable object
name, and final server-computed MD5/size are compared with the authenticated local
manifest. Cloud downloads additionally authenticate the entire artifact. Object
names include source installation, history generation and random backup UUID.
There is no mutable cloud `latest` pointer or automatic promotion.

The recovery point is the database snapshot time (UTC), conservatively recorded
at the start of its snapshot transaction, **not** transfer/upload completion.
Five minutes is a target cadence, not a loss bound: dump time, serial transfer,
queues, outages, full disks and retries can make it much older. Acknowledged
transfer integrity is separate from a successful restore test. Changes after the
newest usable off-primary snapshot can be lost if primary storage is permanently
lost. A flat battery normally causes an outage; PostgreSQL can recover committed
records when surviving storage restarts. Unsaved browser forms are not backups.

## Provision both laptops while online

Use Node.js **22 or newer supported LTS** (the official Google libraries require
22+), npm dependencies installed on both hosts, matching application code and the
**same PostgreSQL major version** (this workflow checks it). Different CPU
architectures and Mac/Windows combinations are supported through logical dumps.
`PG_BIN` must contain compatible `pg_dump`, `pg_restore`, `createdb`, `dropdb`.
Do not copy a live PostgreSQL data directory or the primary's entire `.env`.

To prepare the spare for restores and takeover, follow [the new-host setup guide](developer-setup-guide.md#appendix-a-prepare-a-new-mac-or-windows-host)
through **A5**. Set up its own cluster, local role with `CREATEDB`, local
credentials and `DB_HOST=127.0.0.1`. **Skip A6 and A7 on the spare**: do not load
`db_setup.sql`, run `setup:backend` or seed/reset accounts. `DB_NAME=postgres` is
sufficient before restoring; there need not be an empty clinical database.
Build the spare's frontend beforehand with `npm run build`, without starting it.
Keep PostgreSQL `listen_addresses='localhost'`. The database helper controls only
`.local-postgres/data`; for a service-managed database, start that service yourself.

Use the intended clinic time zone on each OS and PostgreSQL, and check both clocks
before each day. Pairing requests allow 60 seconds clock skew. Keep laptops awake,
plugged in, with sufficient disk space for encrypted history, a temporary plaintext
restore dump and a separate restored database. Use local, private disk folders,
not shared/cloud-synchronized working directories. File creation uses owner-only
permissions on POSIX; on Windows, restrict folder ACLs to the operator and local
administrators (Node mode bits do not set Windows ACLs). Enable device encryption
and secure the removable recovery-key storage.

### Configuration examples

All recovery/backup/restore CLIs explicitly load `apps/backend/.env.production`,
then shared `.env`; shell variables take precedence over both. Recovery commands
report only sanitized status. No private bundle, token, password, credential path
or resumable URL belongs in chat, Git, screenshots or staff handouts.

Backend shared `.env` on **each** host, with its own values:

```dotenv
DB_HOST=127.0.0.1
DB_PORT=5433
DB_USER=veasna_app
DB_PASSWORD=REPLACE_LOCALLY
DB_NAME=veasna_screening
PORT=3000
JWT_SECRET=REPLACE_WITH_THIS_LAPTOP_SECRET
# Mac example; use the installed path:
PG_BIN=/Library/PostgreSQL/18/bin
# Windows alternative (choose one PG_BIN line):
# PG_BIN=C:/Program Files/PostgreSQL/18/bin
```

Use the actual local port; the prepared Mac may use 5432. The spare initially uses
`DB_NAME=postgres`. Do not copy the primary's database or JWT passwords.

Primary `apps/backend/.env.production`:

```dotenv
NEXT_PUBLIC_FRONTEND_URL=http://localhost:3001
ALLOW_LAN_ORIGINS=true
MDNS_NAME=veasna
RECOVERY_ENABLED=true
RECOVERY_ROLE=primary
RECOVERY_INTERVAL_MINUTES=5
RECOVERY_MAX_BYTES=21474836480
# Optional absolute private folder, identical for every CLI and server on THIS host:
# RECOVERY_DIR=/Users/operator/VEASNA-recovery
# Windows alternative:
# RECOVERY_DIR=C:/VEASNA-private/recovery
RECOVERY_PORT=3002
RECOVERY_BIND=0.0.0.0
```

Spare `apps/backend/.env.production`:

```dotenv
ALLOW_LAN_ORIGINS=true
MDNS_NAME=
RECOVERY_ENABLED=true
RECOVERY_ROLE=standby
RECOVERY_MAX_BYTES=21474836480
# Optional absolute private RECOVERY_DIR as above, on this laptop's own disk.
# Leave cloud disabled until project/bucket/location/auth/custody approval:
# RECOVERY_GCS_BUCKET=APPROVED_EXISTING_PRIVATE_BUCKET
```

`init-primary`/`pair` set enabled, role and mDNS entries atomically in production
configuration. Other settings keep their existing values and file mode. Unset
shell `DB_NAME`, `MDNS_NAME`, `RECOVERY_ROLE` and `RECOVERY_ENABLED` before these
configuration-changing commands or promotion. Otherwise a shell override could
make a successful file edit ineffective; the CLI refuses it. Keep `RECOVERY_DIR`
stable and consistently set in shared configuration or the shell when initializing.
Never move/delete that private directory to bypass a standby guard.

Leave production frontend `NEXT_PUBLIC_BACKEND_URL` **unset**. Browser requests
then follow the page hostname on port 3000. Staff keep
**http://veasna.local:3001**. `localhost` means the device making the request.
mDNS maps `veasna.local` to the active host's current LAN address. HTTPS is not
configured; a mistyped HTTPS link fails before the HTTP app can redirect it.
An empty `MDNS_NAME` alone is not a role guard; the persisted standby role blocks
the backend before any migrations or housekeeping, and normal production startup
blocks both frontend and backend.

### One-time pairing

Run commands below from the project root on Mac Terminal or Windows PowerShell.
On Windows, `npm.cmd` may be used if PowerShell blocks `npm.ps1`. Quoted paths
with spaces are supported; there are no Unix shell pipelines in the workflow.

On the **primary**, using its existing administrator login when prompted:

```text
npm run recovery -- init-primary
npm run recovery -- export-pair --out "/PRIVATE-USB/clinic.veasna-pair.json"
```

Windows path example for the second command:

```powershell
npm run recovery -- export-pair --out 'E:\Private Recovery\clinic.veasna-pair.json'
```

Password entry is hidden. Export is exclusive: it will not overwrite an earlier
key copy. The bundle contains recovery keys AND a narrowly scoped machine pairing
secret. Retain an independent secured copy outside the primary/spare (for example,
an encrypted USB held by the designated custodian), and one usable offline on the
spare. Agree custody/replacement access with the owner before field use. Do not
rely on a key only on the Mac or an online key service.

Physically carry the private bundle to the intended **spare**. With the project
and its Node dependencies already installed, pair and start the worker together:

```text
npm run clinic-backup -- --file "/PRIVATE-USB/clinic.veasna-pair.json"
```

This saves the standby role and primary address for later runs. The worker can
receive backups before you provision PostgreSQL for restores. Press Ctrl+C to
stop the worker. To save pairing without starting it, use
`npm run recovery -- pair --file "/PRIVATE-USB/clinic.veasna-pair.json"`.

The default primary address is `http://veasna.local:3002`. For an explicit fallback,
first verify the primary's actual address and reservation in the Deco app and its
source/history printed by `recovery status`. Then pair with BOTH addresses:

```text
npm run clinic-backup -- --file "E:\Private Recovery\clinic.veasna-pair.json" --primary http://veasna.local:3002 --fallback http://VERIFIED-RESERVED-IP:3002
```

Replace the placeholder; do not type `.50` or `.52` from old examples. Either
address must authenticate using the same pairing secret AND pinned source/history.
An unrelated laptop advertising `veasna.local` is refused. To change an existing
standby's verified address/key bundle, stop its worker, repeat `pair` with
`--replace-pairing`. Old artifacts/keys are preserved, but automatic selection
uses only the newly pinned history. Keep older independent bundles for historical
recovery. Pairing is a physical/operator action, not an ordinary staff login.

Allow TCP 3002 inbound on the primary's **private clinic network**, preferably
restricted to the spare's reserved address. Keep database ports closed to the LAN.
Mac: approve Node's incoming private-LAN connection in the firewall configuration.
Windows elevated PowerShell example (replace the verified address):

```powershell
New-NetFirewallRule -DisplayName 'VEASNA paired backup' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 3002 -Profile Private -RemoteAddress VERIFIED-SPARE-IP
```

Staff ports remain 3000/3001 and mDNS UDP 5353 as described in the LAN guide.

## Daily operation

Primary (project-local PostgreSQL):

```text
npm run clinic
```

With an existing PostgreSQL service: start the service, then `npm run build` and
`npm start`. Backup startup remains **after migrations**, so take an explicit
snapshot before updating software. With recovery enabled there is only the new
five-minute scheduler; the old two-hour scheduler does not run alongside it.

Spare (one foreground worker, no frontend build/server, DB connection, migrations,
auto-discharge, seeding or mDNS):

```text
npm run clinic-backup
```

Leave this terminal open. Its PID lock prevents a second uploader/receiver. It can
receive/upload without its PostgreSQL cluster running. The default loop is 15
seconds, serial receive + one cloud chunk; requests time out and retry. A large
snapshot may take multiple loops. Its next startup reuses partial artifacts and
upload sessions; it verifies complete size/hash and AEAD before acknowledging.
The uploader continues with its local queue if the primary disappears. Keep
network/storage permissions consistent across restart. Ctrl+C stops gracefully.

From a second spare terminal:

```text
npm run recovery -- status
npm run recovery -- cloud-status
npm run recovery -- list
npm run recovery -- stop
```

Stop is a persistent request: allow current bounded I/O to finish and the PID lock
to disappear. After an abrupt kill/reboot, dead-PID locks are recovered on restart;
an unreadable/ambiguous lock fails closed for operator inspection. Never delete
a lock while its owner is running. Snapshot jobs have a 15-minute process deadline
(`RECOVERY_JOB_TIMEOUT_MS` can change it); pathological OS/filesystem hangs still
require operator attention.

Primary manual snapshot (including while its scheduled service is running):

```text
npm run backup
npm run recovery -- snapshot
```

Both use the same lock/stream; concurrent jobs report busy rather than creating
overlapping dumps. A manual snapshot does not need the clinic server running.
Sign in as admin and open **account menu → Backups** for local age, spare heartbeat,
off-primary point, cloud progress/errors and separate restore-test status. It polls
every 15 seconds. A disconnected spare is stale after 90 seconds; snapshot age
warnings start at 15 minutes for the default cadence. The CLI has the same status.
Existing public `/health` fields stay unchanged; private operational status is
at admin-only `/api/recovery/status`.

## Cloud setup, after owner authorization

No bucket is provisioned by this code. Before any real upload obtain the approved
Google project, existing **private** bucket (or specific creation permission),
location/region, billing/account access, recovery-key custody and retention policy.
Use uniform bucket-level access and public access prevention; do not enable public
objects. A scoped uploader needs object create/get/list for the VEASNA prefix,
not object delete or project administration. Bucket IAM and lifecycle rules are
an owner/cloud-administrator provisioning task. Cloud Run is unnecessary; its
default container filesystem is not a durable destination.

On the spare only, configure Google Application Default Credentials using the
approved identity, for example the official `gcloud auth application-default login`
flow while online, or an owner-provisioned local service-account credential file.
If using a file, set `GOOGLE_APPLICATION_CREDENTIALS` privately in the spare's
shared `.env`; never export it in the pairing bundle. Configure the approved
`RECOVERY_GCS_BUCKET` in the spare's production file, then restart the worker.
The primary need not have Google credentials or bucket configuration. Cloud being
disabled/offline/unauthorized cannot prevent a save or a LAN copy.

Normal clinic Wi-Fi (`VEASNA`, password `veasna12345`) is local only: three Deco X20
units without a WAN uplink. Wi-Fi connectivity alone does not prove internet.
Give the spare a **working additional internet route while retaining its Deco
connection**, such as a compatible phone USB tether or separate network adapter.
Phone mobile data alone does not give the laptop internet. Check the OS routing
and actual cloud status; avoid moving the spare to a phone Wi-Fi hotspot that
removes clinic-LAN access. Do not turn on internet sharing/bridge the clinic LAN
without a considered network configuration. Renew expired ADC on the uploader
and let persisted exponential backoff (jitter, up to one hour) retry; restarting
preserves its retry deadline. Private session files must not be logged/shared.

## Storage, retention and old backups

The new default is a **20 GiB per-host recovery-artifact/state cap, with NO automatic
deletion**, configurable using `RECOVERY_MAX_BYTES`. A safety allowance is reserved
for manifests/state; restore staging also needs budget. This cap does not include
the database itself, restored databases, legacy `backups/` or filesystem overhead.
Monitor actual free space too. Near-cap, permission and disk-full failures show a
warning; the clinical backend continues accepting saves. Pending/in-flight and
the only usable protected copies are never pruned by this feature. All completed
versions are retained. Cloud objects have no application deletion scheduler.

This is a bounded, deliberately conservative initial policy: after enough time
without approved archival/storage expansion, NEW backups stop; protection ages
visibly rather than deleting existing history. The pending queue is bounded by
that disk cap, oldest sessions finish before a new session starts, and receiver
progress is retained. A new receiver first requests recent snapshots, prioritizes
any interrupted transfer, and backfills available older versions. It does not
silently supersede/delete pending versions. The LAN catalog is capped at 256 recent
entries; older local/cloud versions remain available for explicit recovery.

Ask the owner for retention duration, available storage and authorized deletion
rules before changing this policy or configuring GCS lifecycle expiration. Archive
old completed copies only after independently verifying multiple recovery versions
and retaining pending sources; no automated prune command is supplied. Do not
apply `BACKUP_KEEP=30` to this new five-minute stream: that would retain only about
2.5 hours. Existing legacy dump history is untouched. With `RECOVERY_ENABLED`
unset/false, the old startup/two-hour schedule, `BACKUP_DIR`, `BACKUP_KEEP` and
`BACKUP_INTERVAL_HOURS` behavior remain available.

Legacy `npm run restore -- FILE.dump --check` still works. Unchecked legacy restore
switches **production** DB_NAME only after success, preserving the old database;
it is refused on a standby. Prefer the explicit recovery/promotion workflow for
host takeover. Legacy production backup/restore CLIs now consistently load production
settings; development-only restore users must explicitly select their DB connection.
`npm run backup -- USB_FOLDER` remains a legacy-mode command. With the new feature
enabled, copy the desired complete `RECOVERY_DIR/jobs/UUID` folder to private USB
storage using the OS file manager, along with a separately secured key bundle;
never copy `.tmp-*` or `.receive-*` as complete snapshots. The spare's completed
folder is the preferred offline copy. To recover an archived folder on a prepared
replacement, pair using the matching bundle and copy the whole UUID folder back
under its private `RECOVERY_DIR/jobs`, then run `list` and `restore --check`.

Key rotation: on the primary run `npm run recovery -- rotate-key` (admin prompt),
export a NEW private bundle under a new filename, update the independent custody
copy and explicitly re-pair the stopped spare using `--replace-pairing`. Old keys
remain for old artifacts. Until re-paired, new-key artifacts fail authentication
on the spare; treat protection as stale. Never delete an old key while its backups
are required. If every copy of the recovery key is lost, encrypted backups cannot
be restored. Preserve surviving primary storage and seek the independent key copy;
there is no password reset/decryption bypass.

## Local-only recovery and manual takeover

On a paired spare with its project-local PostgreSQL cluster already provisioned,
run:

```text
npm run clinic-takeover
```

The command shows the newest completed local backup from the paired host and its
snapshot time. Power off the old host or disconnect it from the clinic network
before typing `TAKEOVER`. The command starts PostgreSQL, requests the backup
worker to stop and waits for its lock. It then restores and verifies the selected
backup. Sign in as the restored administrator to switch the spare to active and
launch the clinic. The old host must stay isolated when it comes back.

To choose a specific backup, run `npm run clinic-takeover -- --id BACKUP-UUID`.
If the selected backup fails verification, the command stops. Use
`npm run recovery -- list` to check your options before choosing another backup.
After an interrupted promotion, run `npm run clinic-takeover` again to resume the
same switch. Once the switch completes, use `npm run clinic` for normal restarts.

Use the steps below for a restore check, step-by-step takeover, or a separately
managed PostgreSQL service.

1. Record the newest complete point from `npm run recovery -- list` on the spare.
   Each entry identifies source/history, UTC snapshot age and restore-test fact.
   Manifest authentication is checked on listing; full artifact verification is
   repeated before any restore. Choose the intended history and an explicit UUID.
   A transfer acknowledgement alone does not mean the database has been tested.
2. Start **only** the spare's local PostgreSQL cluster (`npm run db:start`), or its
   separately managed service. Do not start the clinical app to test the backup.
3. Restore-check (no DB_NAME, role, mDNS or active-service change):

   ```text
   npm run recovery -- restore --id BACKUP-UUID --check
   ```

   This authenticates/decrypts into private temporary staging, restores into a
   random NEW database, checks every public table's row count, catalog compatibility,
   functions/triggers/indexes/enums/constraints, foreign-key creation, sequences,
   accounts/audit columns and representative read-only joins, then drops the test
   database. The old database and configuration stay intact. It never seeds accounts.
4. If ready to take over, prepare a verified new database without switching:

   ```text
   npm run recovery -- restore --id BACKUP-UUID
   npm run recovery -- stop
   ```

   Wait for the spare worker terminal to finish. Earlier prepared databases are
   deliberately preserved; record them for later owner-approved cleanup. If a
   restore fails halfway, its random database is removed; if cleanup fails, the
   CLI names that disposable database for local inspection. Source backup untouched.
5. **Physically power off the former host or disconnect/isolate every one of its
   clinic-network interfaces.** Missing ping, flat display or empty `MDNS_NAME`
   is not proof it cannot accept writes. No software fencing is claimed. Stop any
   local app on the spare; promotion refuses listeners on ports 3000/3001.
6. With isolation personally confirmed:

   ```text
   npm run recovery -- promote --former-host-isolated
   ```

   Authenticate using the **restored administrator account**. The command rechecks
   the prepared database, journals the switch, preserves production file values
   and permissions, atomically switches DB_NAME/role/MDNS_NAME in that one file,
   creates a new active source/history and starts `npm run clinic`. If using an
   installed PostgreSQL service instead of the project-local cluster, the committed
   switch may outlive a failing `db:start`: start the already-prepared app with
   `npm start` after verifying its existing production build. The former database
   is preserved. Staff may need to sign in again and reload after mDNS caches expire.
7. Check local health, sign in, read representative records and test saves as
   appropriate for the clinic. Test the **named HTTP URL on a separate staff
   device** and the verified numeric fallback. IP success does not prove mDNS.
   Pair a new spare to the new primary and repeat protection checks.

Promotion interruptions are explicit: `promotion.json` blocks clinical startup
until its phase is complete. Repeat `promote --former-host-isolated` to resume the
same validated switch, including admin verification and isolation confirmation.
An unrelated edit of production configuration causes a refusal, preserving the
journal for reconciliation. Do not remove it to bypass the guard. If the switch
committed but the frontend build/start failed, correct startup and run `npm run
clinic`; the recovered database remains selected. Do not restore again just to
restart an app. If the app has already accepted new writes, take a new backup
before considering any rollback; never silently switch back to the old snapshot.

## Cloud recovery

Local spare copies take priority. When they are unavailable and internet works,
on a replacement prepared/pinned with the independently retained matching bundle:

```text
npm run recovery -- cloud-list
npm run recovery -- cloud-download --id BACKUP-UUID
npm run recovery -- restore --id BACKUP-UUID --check
```

Configure that host's approved bucket/ADC first. A download is bounded and fully
authenticated before being published; interrupted cloud downloads restart (LAN
copies and cloud **uploads** resume). Then follow local takeover steps 4–7. The
cloud catalog filters by the pinned source/history and sorts authenticated snapshot
sequence, not object creation time. To inspect a different historical generation,
use a separate private recovery folder and its matching retained bundle. Never
let an old-history worker decide what the new active host should restore.

When the former Mac returns, keep it isolated, stop its app/worker and preserve its
old database for owner review. Export a pairing bundle from the NEW primary.
Prepare the former laptop as a fresh standby in a new private recovery directory,
with `RECOVERY_ROLE=standby` and empty `MDNS_NAME` set **before** reconnecting. Do
not move its existing role guard merely to run it as active. Re-pair/import the
new history and prove a restore check before any future promotion. There is no
record merging or automatic reconciliation of divergent clinical histories.

## Pre-trip drill and measured evidence

Use synthetic data and a disposable database/isolated network for destructive
practice; never seed, run destructive SQL or test account resets against clinic data.

1. Provision a matching spare and independent key copy; record OS/PostgreSQL/commit,
   clocks, disk budget and verified address fallback.
2. Take a snapshot with nonempty linked synthetic patients/visits, staff accounts,
   audit data and functions/triggers. Record size/time in `recovery status`.
3. Run the spare worker, interrupt a LAN transfer, restart it and confirm only a
   COMPLETE authenticated artifact advances the displayed off-primary point.
4. Disconnect the spare and internet. On the primary, sign in and save/read a
   synthetic record. Observe stale protection warnings; reconnect and verify copies.
5. On the spare, run `restore --check`. Confirm DB_NAME/role/mDNS unchanged. For a
   controlled takeover drill, stop the worker, physically isolate the old test host,
   prepare/confirm/promote, then test login, clinical reads/writes and two-device
   live updates. Keep the previous host isolated until re-paired as standby.
6. On the actual X20 kit test `http://veasna.local:3001` from each staff OS/browser,
   mDNS after takeover, the reserved numeric fallback and Windows startup.
7. Only with cloud approval, upload encrypted **synthetic** data, interrupt/restart
   the uploader, download to a clean recovery directory and restore-check it. Record
   project/location/identity/IAM review without recording keys/session URLs.

Measured on this Mac with Node 24.13.0, PostgreSQL 18.4, a newly initialized
loopback-only temporary cluster and **synthetic data only**: 21 application tables,
2 accounts, 1 patient, 1 linked visit/station and form options produced an encrypted
snapshot of approximately **85,103 bytes in 102 ms** (one run; ciphertext UUID/header
length can vary). That includes schema overhead and is not a clinic-capacity
benchmark. Measure real representative size/time privately during the approved
host drill before sizing storage/bandwidth or assuming a five-minute cadence.

Automated tests cover authenticated encryption failures, wrong/missing keys,
truncation, offset recovery and persisted nonce replay rejection after listener
restart; concurrent snapshot exclusion; storage-cap failure with retained copies;
controlled GCS session expiry/probe/backoff/final-integrity failures; sanitized
status/admin permissions; actual PostgreSQL snapshot/restore with preserved hashes,
audit fields, sequence writes, restored login/API reads and writes; a save while a
backup request stalls; and an interrupted promotion switch that resumes from its
journal. These use fixtures or disposable loopback services, **not real GCS/Deco**.
The test injects a service-idle check during promotion to avoid stopping this
workspace's already-running app; real service fencing/takeover is a field check.

Repeat the isolated database suite on Mac with:

```bash
RUN_RECOVERY_DB_TESTS=1 PG_BIN=/Library/PostgreSQL/18/bin npm test --workspace apps/backend -- --runInBand tests/recovery.database.test.js
```

On Windows PowerShell:

```powershell
$env:RUN_RECOVERY_DB_TESTS='1'
$env:PG_BIN='C:\Program Files\PostgreSQL\18\bin'
npm test --workspace apps/backend -- --runInBand tests/recovery.database.test.js
Remove-Item Env:RUN_RECOVERY_DB_TESTS
```

It creates and removes its OWN temporary cluster/database, uses a random loopback
port and never reads the clinic `.env`. Core suites: `npm test --workspace
apps/backend -- --runInBand`, `npm test --workspace apps/frontend -- --runInBand`,
`npm run lint`, `npx tsc --noEmit -p apps/frontend/tsconfig.json`.

Not yet exercised: actual Windows execution/ACLs/firewall/startup, cross-CPU restore,
real Deco/mDNS or USB-tether routing, whole-host power loss, actual administrator
pairing/key custody, field promotion and old-host return, approved GCS IAM and real
upload/download/restore. No cloud resources were created, patient data uploaded,
PR published, merge or deployment performed. Record these acceptance results
before field use; mocked cloud responses do not establish live-cloud readiness.

Protocol references checked during implementation:
[PostgreSQL logical dumps](https://www.postgresql.org/docs/18/backup-dump.html),
[PostgreSQL durability](https://www.postgresql.org/docs/18/wal-reliability.html),
[GCS resumable uploads](https://cloud.google.com/storage/docs/resumable-uploads),
[chunk/probe protocol](https://cloud.google.com/storage/docs/performing-resumable-uploads),
[official Node storage library](https://cloud.google.com/nodejs/docs/reference/storage/latest),
[Cloud Run filesystem](https://cloud.google.com/run/docs/container-contract#file_system).
