# Veasna

Veasna is the patient screening system for Veasna clinics. It handles registration,
station queues (Triage, Dental, Consult, Physiotherapy, Partner NGO: CARIS Foundation, Pharmacy) with a red TB
flag, referrals, prescriptions linked to pharmacy stock, and analytics.

It is built to run **without internet**. One laptop (the "host") runs the database
and the server. Other laptops and tablets on the same router open the app in a
browser using the host's IP address.

The project has three parts:

| Folder | What it is |
| --- | --- |
| `apps/backend` | The server and database connection (Express + PostgreSQL) |
| `apps/frontend` | The web app staff use in the browser (Next.js) |
| `apps/desktop` | An optional desktop window around the web app (Electron) |

## First-time setup

Use a **supported Node.js LTS release** compatible with the frontend's engine
requirement and a **supported PostgreSQL release** on the host. The prepared Mac
uses PostgreSQL 18. For the project-local database and one-command `clinic` path
on a fresh Mac or Windows host, follow the complete
[new-host appendix](docs/developer-setup-guide.md#appendix-a-prepare-a-new-mac-or-windows-host).
The steps below summarise the existing PostgreSQL service path.

1. Install everything from the project folder:

   ```bash
   npm install
   ```

2. Create the database. Follow [database setup](apps/backend/README.md#database-setup-first-time)
   in the backend guide.

3. Create the settings files, then fill in your database password and a long random
   `JWT_SECRET` in `apps/backend/.env`:

   ```bash
   npm run setup:env
   ```

   `npm run dev` uses the `.env.development` files (`localhost`), and `npm run build` /
   `npm start` use the `.env.production` files (clinic network). See
   [development and clinic settings](docs/performance-and-lan.md#development-and-clinic-settings).

4. Check the database connection and create the sign-in accounts:

   ```bash
   npm run setup:backend
   ```

5. Optional: load sample patients and pharmacy stock for practice:

   ```bash
   npm run seed:demo
   ```

## Running a clinic day

For the full six-step Mac/Windows host and Deco X20 walkthrough, see the
[developer and clinic setup guide](docs/developer-setup-guide.md).

Use the **built** version during clinics. It is much faster than development mode.
Check the host's clinic date, time and time zone before starting; startup can
automatically discharge visits from earlier host-calendar days.

```bash
npm run build   # once, and again after changing settings or updating the code
npm start       # starts the server and the web app together
```

For a [project-local PostgreSQL database](apps/backend/README.md#optional-project-local-postgresql-on-mac-or-windows),
run all three steps with one command from the project folder:

```bash
npm run clinic
```

This starts the database (or keeps it running), builds the production frontend, then
starts the app. Each step runs only if the previous one succeeds.

If `npm run clinic` stops with `EADDRINUSE` or `Port 3000 is already in use`, an older copy
is still running, for example from another terminal or one started in the background:

```bash
npm run clinic-status   # shows any VEASNA server or web app running on this host
npm run clinic-stop     # stops them all, then run npm run clinic again
```

Stopping loses no data: saved records are already in PostgreSQL, which keeps running, and the
server is asked to close its database connections cleanly first.

Then, on each staff device connected to the clinic Wi-Fi, open
**<http://veasna.local:3001>**. The current setup uses **HTTP**; HTTPS is not
configured. Keep the port `:3001` in the address.

With local discovery working and the default production backend URL left unset,
the name follows the host's current LAN IP. Staff can keep this link if the IP
changes. `localhost` means the device running the browser and is a host-only
shortcut, not a staff link. If a device cannot resolve the local name, use
`http://<current-host-IP>:3001` as its fallback. See the
[address explanation](docs/developer-setup-guide.md#http-the-local-name-and-localhost).

On a Mac, Chrome asks once to find devices on local networks: click **Allow**. If it
shows `ERR_ADDRESS_UNREACHABLE` while Safari works, open
`http://veasna.local:3001/connect` in Safari for the fix. That page lists the links and
the steps for each kind of device, and prints as a card for the clinic wall. See
[Macs and Chrome](docs/performance-and-lan.md#macs-and-chrome).

**Android tablets: use the IP address, not `veasna.local`.** Android tablets often can't
look up `.local` names: Chrome shows "This site can't be reached … DNS address could not be
found" (`DNS_PROBE_STARTED`). The request fails on the tablet before it reaches the host, so
nothing on the host can fix it, and turning off Private DNS doesn't help. Instead:

1. Find the host's current address in the **host terminal**: the startup log shows it on
   the `LAN:` line, e.g. `LAN: http://192.168.68.54:3000/health`. The address is not
   reserved in the Deco app, so it can change; check it each clinic day.
2. On the tablet, open that address with port `3001`, e.g. `http://192.168.68.54:3001`
   (the host's address at the December 2026 clinic), and add it to the home screen.

For any other connection issues, consult Brendan.

Before the clinic opens:

- Power on the Deco routers. Give the host laptop a fixed IP in the Deco app (see
  [setting up the Deco routers](docs/performance-and-lan.md#1-set-up-the-deco-routers))
  and keep it plugged in and awake.
- Check the host's **date, time and time zone**. Without internet it cannot set its
  own clock, and the clinic day (which patients appear in today's queue) comes from
  the host's clock. Other devices use the host's date too, and show a yellow warning
  bar when their own clock is more than 5 minutes off; correct that device's clock.
- From another device, open `http://<host-IP>:3000/health`. It should show
  `"database": "ok"`.
- Print the connect card: open `http://veasna.local:3001/connect` and click **Print this
  as a card**. Put it up where staff set up devices.

After the clinic closes, back up onto a USB stick: `npm run backup -- E:\veasna-backups`
(or drag the USB folder onto `backup.cmd`). `npm start` also saves a backup every 2 hours.
Before each trip, run `npm run restore -- latest --check` to prove the backup restores.
See [backups and restoring](apps/backend/README.md#backups).

If the Wi-Fi is weak, devices keep working: typing is kept on each device, an amber bar
shows when the host can't be reached, and lists and forms reload by themselves once it
can. See [when the Wi-Fi is weak](docs/performance-and-lan.md#when-the-wi-fi-is-weak).

For connecting several devices through a router, giving the host a fixed address
in the Deco app, and opening the app at `http://veasna.local:3001` instead of the IP,
see [running on a local network](docs/performance-and-lan.md).

## Signing in

There is one fixed account, the admin, plus one shared account per screening day that
the admin creates on the **Accounts** page for everyone else.

| Account | Password | Can do |
| --- | --- | --- |
| `admin` | `admin12345` | Everything, including deleting records, Station data and Accounts |
| e.g. `dec13village` | set by the admin | What the admin ticked when making it. By default: sees everyone queued on its screening day (with their earlier visits, from **Past visits** on the queue card), registers patients and enters and corrects their records, saving only on that day. Seeing or editing earlier days, pharmacy stock, printing and downloads, and Analytics can be ticked too. Once the day is over it is signed out and can't sign in again; its records stay |

There is one clinic: every device sees the same queues, Patient List and pharmacy. The
village a screening is in goes in its account's username.

See [accounts and permissions](docs/user-roles.md) for exactly what each permission allows.

## Feature guides

- [Accounts and permissions](docs/user-roles.md): what the admin and screening-day
  accounts can do, and choosing each account's permissions.
- [Station data](docs/station-data.md): changing the dropdown and checkbox choices in
  station forms.
- [Queue ordering](docs/queue-ordering.md): sorting queues by number or arrival time.
- [Returning to and skipping stations](docs/station-routing.md): changing a patient's route.
- [Consultation referrals](docs/consultation-referrals.md): signing, printing and deleting referrals.
- [Analytics](docs/analytics.md): what each number on the Analytics page means.
- [Running on a local network](docs/performance-and-lan.md): router setup, a fixed host
  address, the `veasna.local` name, checks and network troubleshooting.

A few things worth knowing:

- **New to Veasna?** Press the **?** button at the top of any page for a guided tour.
  A spotlight follows one patient from registration through every station to Pharmacy,
  with a short note on each part of the screen, covering what screening-day accounts
  can do. The page is paused during the tour, so nothing is changed; use **Next** /
  **Back** or the arrow keys, and **Esc** or **✕** to leave at any time, which goes back to
  the page you were on. The **?** pulses until the guide has been opened once on that device.
- Register patients on **Registration**. The **+ (Add patient)** button on Patient List opens
  the same form. The form shows the queue number the patient will get; it is assigned
  automatically. To group a family once they are in the queue, turn on **Group families**
  above Today's Queue, drag their cards onto each other, and turn it off to save (or use
  **Add to family** on Patient List): they share a family letter, keep their numbers, sit together in every
  queue and move between stations together (see
  [queue numbers and families](docs/queue-ordering.md#queue-numbers-and-families)).
  If **Submit** fails on weak Wi-Fi, press it again: a patient the host had already saved
  is not added twice. A returning patient who is still in today's queue can't be queued
  a second time; the message gives their number.
  Pick the **Sticker colour** of the sticker you give the patient (on **Patient Info**):
  it shows as a small coloured tag on their queue number in every queue. An admin can
  change the colours on **Station data**.
  Number fields (height, weight, blood pressure, temperature, age) only accept digits
  as you type, with one decimal place where it makes sense; anything else shows a short
  "numbers only" hint under the field. All vitals are required (marked *). Readings outside wide limits
  (height 30–250 cm, weight 1–300 kg, systolic 50–300, diastolic 20–200, temperature
  30–45 °C) are treated as typing slips and must be corrected: leaving a filled-in field checks
  it, and BMI is only worked out from a height and weight within the limits.
  **Next** checks the tab you are leaving before moving on, puts the cursor in the first field to
  fix, and a red dot marks any tab with fields to fix. The third tab, **HEF & TB**, asks about HEF and NSSF, then the TB red
  flags. Every patient is queued at Triage, which chooses their next stations (a suspected TB patient goes to Consult only); for a flagged patient the Submit button turns red. If Submit can't reach the host, a message
  under the form says the typing is kept and to press Submit again.
- **Suspected TB:** tick 3 or more TB red flags at registration, or press **Flag
  suspected TB** at Triage (also 3 or more). Fewer than 3 doesn't flag the patient, but the
  ticked red flags and TB notes are still saved as noted symptoms: Triage sees them (ticked
  already when it opens **Flag suspected TB**) and they show on Patient Details. A
  flagged patient goes only to the Consult queue, shown in red and marked **TB** in
  every queue, and their stations can't be changed while flagged. The doctor who sees
  them in the TB tent presses **Clear TB** on their card in the Consult queue (and
  confirms), then **Next**; their prescriptions then wait at Pharmacy. Once cleared,
  **Send to** works again, e.g. for a patient flagged by mistake. See
  [suspected TB patients](docs/station-routing.md#suspected-tb-patients).
- **Prescriptions:** doctors prescribe from the pharmacy's stock on the Consult page.
  The stock is reserved at once. The pharmacy hands it over from **Pharmacy →
  Prescriptions to dispense**, or cancels it to release the stock. Dispensing needs
  the admin account or the **Pharmacy stock** permission. On **Pharmacy → Inventory**, the
  medication table sorts by any column, like Patient List (A to Z by drug name at first),
  and its headers stay in place while the list scrolls. **Download stock (Excel)**, on
  Pharmacy and Manage inventory, saves every drug's counts, total stock level and stock
  status as a spreadsheet (with the **Print and download** permission).
- **Referral letters** print with the logo saved at
  `apps/frontend/public/btb-logo.png`, if there is one.
- Queues, patient lists and open forms update automatically on every device when
  someone saves. A patient sent on from another device closes on yours, with a note
  saying where they went.
- The **account menu** (your username, top right) opens out of the button itself.
  It holds Analytics (when allowed), Station data and Accounts (admin), and Logout.
  For a screening-day account it also shows what the account may do (green bubbles, left)
  and may not do (red bubbles, right); its screening
  day shows in a line under the top bar.
- **Phones and tablets.** On a phone the page links fold into one button naming the
  page you are on (tap it for the same pages, in the same order), and the account menu
  is a person icon. On any touch screen buttons are larger (40–44px) and tapping a
  greyed-out button shows why it can't be used yet. The copyright footer shows only
  on screens 1024px wide and up.
- **Patient List** (the first tab) opens sorted by **Last Seen**, most recent first: today's patients
  on top, the most recently registered first. Click any column header to sort by it
  (the sorted header is raised and bold, with a coloured arrow); click again to
  reverse.
- On **Patient List → Download patient data**, choose **Excel (.xlsx)** or **CSV (.csv)**.
  Both formats include the visits your account can download, one row per visit, and work over
  the clinic network without internet. Excel groups fields under station headings, keeps both
  header rows visible while scrolling, and stores phone numbers and IDs as text.
- Deleting, removing or discharging anything asks first in a pop-up that says what will
  happen.
- Always check that a save succeeded before leaving a page. Unsaved work is not
  kept if the connection to the host drops.

## For developers

```bash
npm run dev            # server + web app with live reload (not for clinics)
npm run dev:backend    # server only
npm run dev:frontend   # web app only
npm run dev:desktop    # desktop window (start the web app first)
npm test               # backend tests
npm run lint           # web app lint
npm run check:lan -- http://<backend-IP>:3000 http://<frontend-IP>:3001 <username> <password>
```

Run the default frontend and backend suites with:

```bash
npm test --workspace apps/frontend
npm test --workspace apps/backend
```

PostgreSQL integration tests are opt-in through `RUN_DB_TESTS=1`. Use a dedicated
disposable test database and verify its connection settings before enabling them;
they load credentials from the environment or `apps/backend/.env`. Keep the clinic
database out of test runs.

Database changes are applied automatically when the server starts. More detail:

- [Backend guide](apps/backend/README.md): database setup, settings and how the server works.
- [Frontend guide](apps/frontend/README.md): pages and project layout.
- [Desktop guide](apps/desktop/README.md): the desktop window.
- [API reference](apps/backend/API_DOCUMENTATION.md): server endpoints.
- [Online demo](docs/cloud-demo.md): the hosted test site on Google Cloud. Demo data only; it
  changes nothing about clinic setup.

### AI agent skills

Optional design skills for AI coding tools live in `.claude/skills` (Claude Code),
`.agents/skills` (Codex and others) and `.cursor/skills` (Cursor). The app does not use them
and clinics do not need them.

- Skills are shared through Git. Hooks and local settings are ignored, so each developer opts in.
- The `impeccable` launcher downloads its engine from GitHub on first use. Do this while online.
- Some skills suggest CDN scripts, Google Fonts or Gemini. Do not add these to the app: it must
  work without internet.

## Encrypted backup and spare recovery

On a paired backup laptop, run `npm run clinic-backup`. For the first run, add
`-- --file "/path/to/clinic.veasna-pair.json"` using the private bundle from the
active host. The command saves the standby configuration and starts the worker.

If the main laptop goes down, run `npm run clinic-takeover` on the paired spare.
It shows the chosen backup time and asks you to confirm the old host is isolated.

The optional five-minute encrypted pipeline, backup-only spare, Google Cloud Storage
uploader, admin **Backups** status page and manual takeover commands are documented
in the [backup and recovery operator guide](docs/backup-recovery.md). With
`RECOVERY_ENABLED` unset/false, legacy local backup scheduling/retention stays in use.
Do not run clinic services or account setup on a paired spare.
