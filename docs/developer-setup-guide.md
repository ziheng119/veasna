# VEASNA developer and clinic setup guide

**Draft for owner review.** This guide covers a Mac or Windows host, a TP-Link
Deco X20 3-pack, and staff using browsers on phones, tablets, Macs or PCs.

The host runs PostgreSQL, the backend and the frontend. Staff devices join the
clinic Wi-Fi and open the staff link. Internet is optional during clinic operation.
Prepare the software and the operator's Deco app while internet is available.

## Six-step overview

On a prepared host, follow this sequence. For a fresh Mac or Windows installation,
complete [Appendix A](#appendix-a-prepare-a-new-mac-or-windows-host) first.

1. [Start VEASNA on the host laptop](#1-start-veasna-on-the-host-laptop) with `npm run clinic`.
2. [Set up or reconnect the Deco Wi-Fi](#2-set-up-the-deco-wi-fi-on-the-operators-phone): `VEASNA`, password `veasna12345`.
3. [Connect the host and staff devices to VEASNA](#3-connect-computers-and-devices-to-veasna).
4. [Check the frontend, backend and database](#4-check-the-frontend-backend-and-database).
5. [Check the named link](#5-check-the-local-staff-link), **<http://veasna.local:3001>**, from a separate device.
6. [Distribute the tested link](#6-distribute-the-tested-staff-link).

On an ordinary clinic day, power the already-configured Decos on before starting
the host where practical. If you are creating the Wi-Fi for the first time, you
can build and start the app first; complete the network checks after step 3.
Factory reset belongs to deliberate recovery or rebuilding, not daily startup.

## Existing guides

Setup documentation already exists in these places:

| Guide | Use it for |
| --- | --- |
| [Project README](../README.md) | Project overview and first-time setup |
| [Backend README](../apps/backend/README.md) | Database, accounts, backup and restore |
| [Frontend README](../apps/frontend/README.md) | Frontend settings and development |
| [LAN guide](performance-and-lan.md) | Networking details and additional diagnostics |
| [Accounts and permissions](user-roles.md) | Creating the screening-day account staff will use |

This guide puts the clinic setup into one sequence, with checks before handing the
link to staff.

## Agreed network settings

| Setting | Value | Meaning |
| --- | --- | --- |
| Router kit | TP-Link Deco X20, 3-pack | One main unit and two mesh satellites |
| Operation mode | Wi-Fi Router | The main Deco provides addresses on the offline network |
| Wi-Fi name, also called SSID | `VEASNA` | Use this spelling and capitalisation |
| Wi-Fi password | `veasna12345` | Wi-Fi access; app sign-in uses separate credentials |
| Internet connection type during offline setup | Dynamic IP | This is the Deco's WAN setting |
| Staff link | <http://veasna.local:3001> | Frontend, using the local name |
| Named backend check | <http://veasna.local:3000/health> | Backend and database reachability |
| Example fallback host IP | `192.168.68.50` | Recheck the host's current address before using this fallback |
| Frontend port | TCP `3001` | The web app staff open |
| Backend port | TCP `3000` | API, live updates and health |
| Local discovery | UDP `5353` | mDNS resolves `veasna.local` |

**The numeric LAN addresses in this guide are examples, not permanent settings.**
A host can receive `192.168.68.52` for one lease and `192.168.68.50` later. The app
does not assign those addresses. Confirm the host's current address in step 3
before using a numeric link. A startup log shows the address at that moment; it
does not prove an address reservation exists. A factory reset of the main Deco
can remove the reservation.

Here, “staff link” or “public link” means an address people can use while connected
to the clinic network. The current configuration uses `http://` and includes
`:3001`. No purchased domain, client app or certificate installation is needed for
devices that support the local name. Test every device type used at the clinic;
an IP bookmark is the fallback where local discovery is unavailable.

### HTTP, the local name and localhost

**The staff link is <http://veasna.local:3001>. Use `http://`; HTTPS is not
configured.** Entering `https://veasna.local:3001` will not work with this setup.
The `:3001` port is also required.

| Address | What it reaches | Who should use it |
| --- | --- | --- |
| `http://veasna.local:3001` | The host's current LAN IP, resolved through local discovery, on frontend port `3001` | Staff on the clinic network |
| `http://192.168.68.50:3001` | The device currently assigned that exact IP, on port `3001` | An IP fallback, after confirming it belongs to the host |
| `http://localhost:3001` | Port `3001` on the device running the browser | The operator checking the app on the host itself |

`veasna.local` resolves to the host's LAN IP. It does not resolve through or depend
on `localhost`. On a staff phone, `localhost` means that phone, not the host laptop.

For example, the name can follow an address change like this:

```text
Earlier: veasna.local -> 192.168.68.52 -> frontend port 3001
Later:   veasna.local -> 192.168.68.50 -> frontend port 3001
Staff keep using: http://veasna.local:3001
```

This depends on VEASNA running with `MDNS_NAME=veasna`, working local discovery
between the devices and the host, and the default production frontend setting
that leaves `NEXT_PUBLIC_BACKEND_URL` unset. Devices must remain connected to the
clinic network. A changed IP may require a reload or time for an old name answer
to expire; it does not require handing out a new named link.

An IP reservation is still useful for the fallback. A normal main-Deco reboot
preserves its settings; a factory reset of the main Deco clears them. After that
factory reset, rebuild the network, reconnect the devices, recreate the
reservation and repeat the access
checks. The configured staff name can stay `veasna.local` even if the new IP differs.

### HTTP and HTTPS support

| Protocol | What it provides | Current VEASNA setup |
| --- | --- | --- |
| HTTP | Web requests without TLS encryption or certificate-based server verification | Enabled at `http://veasna.local:3001` |
| HTTPS | Encrypted web requests and server verification using a trusted certificate | Not configured |

HTTPS protects the connection between the browser and server. Being on the clinic
Wi-Fi does not itself turn an HTTP connection into HTTPS. See
[MDN's HTTPS explanation](https://developer.mozilla.org/en-US/docs/Glossary/HTTPS).

Both protocols could serve the same frontend and backend through an HTTPS-capable
proxy on the host. However, browser-trusted HTTPS for `veasna.local` would require
installing and trusting a local certificate authority on every staff device.
Without that trust, browsers report certificate errors. This deployment keeps
HTTP to meet the requirement that staff need no extra device setup. See
[local HTTPS and certificate trust](https://caddyserver.com/docs/automatic-https#local-https).

**An accidental HTTPS link cannot be silently corrected by the current HTTP app.**
The browser must establish the HTTPS connection before it can receive a web
redirect. Port `3001` currently serves HTTP, so an HTTPS attempt fails before a
frontend page or backend route can redirect it. An HTTP-to-HTTPS redirect is
possible with working, trusted HTTPS, but is not configured here.

For fewer typing errors, have staff bookmark the full
**<http://veasna.local:3001>** link or scan a QR code containing that exact address.
If someone enters HTTPS, change the beginning back to `http://`.

Any future HTTPS change must cover the frontend, API and live updates together.
The current frontend derives its backend protocol from the page URL, so adding
HTTPS only to the frontend would not be sufficient.

## Before the six steps

### Decide which computer is the host

Choose one laptop to hold the clinic database and run VEASNA. Other computers are
clients unless you deliberately provision them as a replacement host. They do not
need Node.js, PostgreSQL or a checkout of the project.

Keep the host plugged in, awake and with its lid open during the clinic. Check its
date, time and time zone **before starting VEASNA**. The host decides the clinic
date, account expiry and when earlier visits are automatically discharged. Use
the clinic's intended local time zone, for example `Asia/Phnom_Penh` for Cambodia
or `Asia/Singapore` for Singapore.

### Check whether the host is already prepared

The six steps below assume:

- The repository and npm dependencies are already on the host.
- PostgreSQL binaries are installed and `PG_BIN` points to their `bin` directory.
- This checkout has an initialized `.local-postgres/data` cluster.
- `veasna_screening`, its tables and its initial admin account already exist.
- The backend database credentials and `JWT_SECRET` have been filled in.
- The production settings enable LAN requests and `MDNS_NAME=veasna`.

A fresh clone on another Mac or Windows PC does not bring the ignored database or
environment files. Complete [Appendix A](#appendix-a-prepare-a-new-mac-or-windows-host)
before trying `npm run clinic` on a new host.

The operator's phone needs the **TP-Link Deco app** and a TP-Link account. Install
the app and sign in while mobile data or another internet connection is available.
Staff phones only need their browser.

## 1. Start VEASNA on the host laptop

### Open the project folder

On **Mac**, open Terminal and change into your checkout. Replace the example path
with the folder containing the top-level `package.json`:

```bash
cd "/path/to/screening-application"
npm run clinic
```

On **Windows**, open a normal PowerShell window and change into your checkout:

```powershell
Set-Location 'C:\VEASNA\screening-application'
npm run clinic
```

The Windows path is an example. Use the actual checkout location on that computer.
Use a regular terminal for starting the app; the firewall configuration later is
the part that needs an administrator PowerShell window.

### What the command does

The root `package.json` defines:

```text
npm run db:start && npm run build && npm run start
```

| Stage | What it does | What to look for |
| --- | --- | --- |
| `npm run db:start` | Starts this checkout's existing PostgreSQL cluster, or leaves it running if already started | `server started` or `Project-local PostgreSQL is already running` |
| `npm run build` | Builds the production Next.js frontend into `apps/frontend/.next-production` | A successful production build, with no build error |
| `npm run start` | Runs the production backend on `3000` and frontend on `3001`; restarts either app process if it crashes | Backend listening message and frontend ready message |

Each stage must succeed before the next runs. Every `npm run clinic` rebuilds the
frontend, so allow it to finish before opening the clinic.

The production backend also:

- Applies the application's incremental schema checks and migrations.
- Announces `veasna.local` when local discovery is enabled.
- Takes a startup backup and schedules another every two hours by default.
- Runs the normal clinic-day housekeeping, including automatic discharge of open
  visits from earlier host-calendar days.

The startup backup runs **after** migrations. Take a separate backup before a
software update; the automatic startup copy is not a pre-update backup.

`npm run clinic` starts an **existing installation**. It does not install npm
packages, install PostgreSQL, initialize a database cluster, create the initial
tables or accounts, configure the Deco, or reserve a host IP. It also does not
restart PostgreSQL automatically if PostgreSQL itself later stops.

### Confirm startup finished

Look for backend output similar to:

```text
Server listening on port 3000 (all interfaces), production settings from .env.production + .env
  This host: http://localhost:3000/health
  LAN:       http://192.168.68.50:3000/health
  Name:      http://veasna.local:3000/health (web app: http://veasna.local:3001)
  Macs using Chrome: click Allow when asked about devices on local networks.
  Help for connecting a device: http://veasna.local:3001/connect
```

The printed LAN address depends on the host's connection **at startup**. If you
join the Deco Wi-Fi afterwards, find the current address in step 3 rather than
copying a line from the old network.

An unset `NEXT_PUBLIC_BACKEND_URL` produces an informational build warning about
using the frontend's hostname on backend port `3000`. That is the intended
configuration for this single-host setup.

Resolve database failures, migration warnings and build errors before handing out
the link. A backend can still start and answer health requests after a migration
warning, so the listening message alone does not prove the schema is ready.

Keep the terminal open throughout the clinic. Closing it or pressing `Ctrl+C`
stops the app processes. PostgreSQL remains running until separately stopped.
On an already-built installation, `npm run db:start` followed by `npm start`
starts the same production app without rebuilding. Use that only when the existing
build matches the code and production settings. Keep `npm run clinic` as the
single-command path when a build is required.

## 2. Set up the Deco Wi-Fi on the operator's phone

### If VEASNA Wi-Fi is already configured

1. Plug in the main Deco and the two satellites.
2. Wait for them to boot and look for the `VEASNA` Wi-Fi network on the phone.
3. Join it using `veasna12345`.
4. Open the Deco app and confirm the three units are part of the same network.
5. Continue to step 3. There is no daily factory-reset step.

An internet warning is expected on a deliberately offline network. Use the app
and LAN checks below to distinguish that warning from a broken mesh connection.

### If the kit is new or needs to be rebuilt

Use one X20 as the main unit. Set it up first with the other two units powered off
or waiting to be added. Keep the phone nearby.

If the X20 is already pulsing blue, it is ready for setup. Otherwise, first try a
normal reboot if you intend to preserve its configuration. A factory reset is
appropriate when deliberately rebuilding the network, recovering unknown settings,
or when ordinary troubleshooting has not restored access.

### Factory-reset an X20 with a pin

**A factory reset clears that unit's configuration.** Rebuilding the main Deco
means recreating the Wi-Fi, mesh membership and address reservations. Connected
devices will lose access during the rebuild. Patient records stay on the host
laptop; resetting the router does not back them up or erase them.

1. Leave the X20 connected to power and allow startup to finish.
2. Locate the recessed **RESET** button on the bottom of the unit.
3. Use a pin or straightened paper clip to press it for approximately **one second**,
   then release it.
4. Wait for the reset/startup sequence and then a **pulsing or blinking blue** light.
   TP-Link's troubleshooting instructions allow about **two minutes** for this.
5. Start the Deco setup flow once it is pulsing blue.

These are Deco instructions, verified against TP-Link's
[reset guide](https://www.tp-link.com/uk/support/faq/1457/) and
[setup troubleshooting](https://www.tp-link.com/baltic/support/faq/2239/).
If the unit stays yellow or never reaches setup mode, check its power supply,
reboot it once, and use the X20 support instructions rather than repeatedly
resetting a working mesh.

For a whole-kit rebuild, reset and re-add the units you intend to reconfigure. If
only one satellite has failed, recover that satellite while keeping the working
main unit's settings.

### Create the Wi-Fi in the Deco app

1. Open **Deco** and sign in with the operator's TP-Link account.
2. Choose **Create a Network / Add a Deco**, then select **Deco X20**.
3. Follow the discovery prompts for the pulsing-blue main unit. Join its temporary
   `Deco_...` Wi-Fi if prompted. Permit the Deco app's local-network access and
   Bluetooth or nearby-device access when requested.
4. Give the main unit a recognisable location label, such as `Clinic main`.
5. At **Internet Connection Type**, choose **Dynamic IP** for this offline setup.
6. Create the clinic Wi-Fi with these exact values:

   | Field | Value |
   | --- | --- |
   | Network name / SSID | `VEASNA` |
   | Password | `veasna12345` |

7. Connect the operator's phone to the newly created `VEASNA` network when prompted.
8. If the internet test fails, use **Skip This Step / Continue without internet**
   when the app offers it, then finish setup.
9. Confirm **More → Advanced → Operation Mode → Wi-Fi Router**. Router mode lets
   this isolated kit assign addresses without an upstream router.

Menu wording depends on app and firmware version. TP-Link documents a skip option
for a failed internet test in its
[main-Deco setup troubleshooting](https://www.tp-link.com/baltic/support/faq/2239/).
If your version refuses to complete the first setup offline, temporarily connect
the main Deco by Ethernet to an existing internet router, finish Dynamic IP setup,
then disconnect the upstream cable and verify the clinic works offline. TP-Link
describes the temporary upstream arrangement in its
[existing-router setup guide](https://www.tp-link.com/us/support/faq/3753/).

The WAN setting above does not give the laptop a fixed IP. Configure the laptop's
reservation in step 3. The screenshot headed **Connect your Deco to the internet**
is the WAN screen; its Static IP fields are not the host reservation form.

### Add the two remaining X20 units

1. Power on the second unit near the main unit.
2. In the Deco app use **+ → Add a Deco** and follow the X20 prompts. A new or reset
   unit should be ready for setup with a pulsing-blue light.
3. Confirm it has joined the same Deco network. Repeat for the third unit.
4. Move each satellite to its clinic position while maintaining a good connection
   back to the mesh. Recheck access near each station after moving them.
5. Use the same main `VEASNA` Wi-Fi for all staff. A guest or isolated network can
   prevent access to the host and local-name discovery.

### Read the X20 lights correctly

| X20 light | Meaning for setup |
| --- | --- |
| Pulsing yellow | Reset in progress |
| Solid yellow | Booting |
| Pulsing blue | Ready to be set up |
| Solid blue | Setup in progress |
| Pulsing green | Firmware update in progress; allow it to finish |
| Solid green | Setup complete with internet connectivity |
| Pulsing red | Satellite has lost its connection to the main unit |
| Solid red | An issue is reported; inspect the app and test the LAN |

Source: [TP-Link Deco X20 LED and button guide](https://www.tp-link.com/us/document/110979/).
On an offline kit, a missing WAN/internet connection can leave an internet error
even while local Wi-Fi works. A green internet indication is not the acceptance
test for VEASNA; the browser checks in steps 4 and 5 are. A satellite that cannot
reach the main unit still needs its mesh connection restored.

## 3. Connect computers and devices to VEASNA

### Join the network

On the **host**, each staff computer and each staff phone/tablet:

1. Open Wi-Fi settings.
2. Select **VEASNA**.
3. Enter **veasna12345**.
4. If warned that the Wi-Fi has no internet, choose to stay connected or use it
   anyway. Confirm the device remains connected to `VEASNA` afterwards.

On a Mac, use **System Settings → Wi-Fi**. On Windows, use the taskbar network
button or **Settings → Network & internet → Wi-Fi**. On phones, use their Wi-Fi
settings. Staff do not need the Deco app.

The host can instead use an Ethernet cable to a Deco. Its Wi-Fi and Ethernet
adapters have different MAC addresses and may receive different IPs. Reserve the
adapter you actually use, or make separate reservations for both.

### Find the host's real IPv4 address

**Mac:** open **System Settings → Wi-Fi → Details → TCP/IP** for `VEASNA` and read
the IP address. If using Ethernet, inspect that connection instead.

For a terminal check, first identify the Wi-Fi device:

```bash
networksetup -listallhardwareports
```

Find the `Device` listed under Wi-Fi. If it is `en0`, run:

```bash
ipconfig getifaddr en0
```

Use the actual device name if different. Read the address for the interface joined
to the Decos, rather than a VPN or virtual adapter.

**Windows:** open PowerShell and run:

```powershell
ipconfig
```

Find **IPv4 Address** and **Default Gateway** under the adapter connected to the
Deco network. The Deco app's connected-client list is another way to identify the
host's address. A self-assigned `169.254.x.x` address indicates the device did not
receive the expected router lease; reconnect and check Router mode/DHCP.

### Reserve the host's address

1. On the host, keep a stable Wi-Fi MAC address for `VEASNA`.
   - **Mac:** use a **Fixed** private Wi-Fi address if available; **Off** also keeps
     the hardware address stable. Avoid a rotating address for this reservation.
     Change this only for the clinic network, then reconnect before reserving.
   - **Windows:** turn **Random hardware addresses** off for the `VEASNA` network,
     then reconnect before reserving.
2. On the operator's phone, join `VEASNA`, open Deco and find the host in the client
   list. Match the active adapter's MAC address if names are ambiguous.
3. Go to **More → Advanced → Address Reservation → +**.
4. Select the host and reserve its current address. This is the simplest option.
5. If you specifically want `192.168.68.50`, use the app's manual reservation or IP
   editing option only after confirming that it belongs to the Deco's LAN range,
   is allowed by its DHCP settings, and is free for this host. Keep another valid
   address if those conditions are not met.
6. Reconnect the host to renew its lease and recheck the actual address. Record it
   before distributing any numeric fallback link.

See [TP-Link address reservation](https://www.tp-link.com/us/support/faq/1795/) and
[Apple's fixed/private Wi-Fi address settings](https://support.apple.com/en-us/102509).
Keep the host's IP assignment automatic (DHCP); the router supplies the reservation.

Restarting VEASNA does not request a new IP. A reservation keeps the host's address
consistent across reconnects on this Deco network while its MAC and reservation
remain unchanged. Recheck after a factory reset, switching adapters or joining a
different network.

### Allow staff devices to reach the host

**Mac host:** if prompted, allow incoming connections for Node.js. Check
**System Settings → Network → Firewall → Options** and permit the Node executable
running the app. `command -v node` in Terminal shows its location. Check that
“Block all incoming connections” is not overriding that allowance. If macOS shows
a local-network permission for Terminal or Node under **Privacy & Security →
Local Network**, permit the app you use to start VEASNA.

Apple documents the application firewall in
[Change Firewall settings on Mac](https://support.apple.com/guide/mac-help/mh11783/mac).

**Windows host:** mark the trusted clinic network **Private**. In an administrator
PowerShell window, inspect the network profile:

```powershell
Get-NetConnectionProfile
```

If the profile is named `VEASNA`, change it with:

```powershell
Set-NetConnectionProfile -Name 'VEASNA' -NetworkCategory Private
```

Use the exact profile name shown for this connection if Windows named it
`VEASNA 2` or something similar. Then add these inbound rules once:

```powershell
New-NetFirewallRule -DisplayName 'VEASNA web and API' -Direction Inbound -Protocol TCP -LocalPort 3000,3001 -RemoteAddress LocalSubnet -Action Allow -Profile Private
New-NetFirewallRule -DisplayName 'VEASNA local name' -Direction Inbound -Protocol UDP -LocalPort 5353 -RemoteAddress LocalSubnet -Action Allow -Profile Private
```

Microsoft documents the commands in
[Set-NetConnectionProfile](https://learn.microsoft.com/en-us/powershell/module/netconnection/set-netconnectionprofile)
and [New-NetFirewallRule](https://learn.microsoft.com/en-us/powershell/module/netsecurity/new-netfirewallrule).

Clients connect to the web/API ports. PostgreSQL should listen only on localhost;
its database port is not needed on staff devices.

## 4. Check the frontend, backend and database

Complete the host checks first, then test from a separate device. This separates
an application problem from a Wi-Fi, address or firewall problem.

### Exact links to check

| Where to open it | Frontend | Backend and database |
| --- | --- | --- |
| Browser on the host | <http://localhost:3001> | <http://localhost:3000/health> |
| Another device, if the host is confirmed at `.50` | <http://192.168.68.50:3001> | <http://192.168.68.50:3000/health> |
| Another device, using the local name | <http://veasna.local:3001> | <http://veasna.local:3000/health> |

If the host has another IPv4 address, substitute that address in both numeric
links. `localhost` is only useful on the host itself; on a phone it means the
phone. Use the complete `http://` address in the browser's address bar.

### Check on the host

1. Open <http://localhost:3001>. Expect VEASNA's login page, or the app if already
   signed in. Confirm the page has finished loading.
2. Open <http://localhost:3000/health>. Expect HTTP `200` and these fields among
   the response's other fields:

   ```json
   {
     "status": "OK",
     "database": "ok"
   }
   ```

3. Check `server_date` and `utc_offset_minutes` against the intended clinic day
   and time zone. The timestamp and additional health fields are normal.
4. Inspect startup output for migration or database errors.

Use `/health` for the backend check. Its bare root at `http://localhost:3000` has
no homepage and can return `Route not found` even while the backend is running.

Optional terminal checks on **Mac**:

```bash
curl --fail --show-error --max-time 15 http://localhost:3000/health
```

On **Windows PowerShell**:

```powershell
Invoke-RestMethod -Uri 'http://localhost:3000/health' -TimeoutSec 15
```

The health endpoint checks database connectivity, not every table or workflow.
Continue with login and the staff-device checks.

### Check from another device over the IP

1. Confirm both the host and test device are connected to the main Deco network.
2. If the confirmed host address is `.50`, open
   <http://192.168.68.50:3000/health> on the test device. Expect `database: ok`.
3. Open <http://192.168.68.50:3001>. Expect the login page.
4. Sign in with an active account and open a page the account can access. Use an
   existing record for a read-only check; avoid adding practice patients to a live
   clinic database.

The Wi-Fi password is separate from the app password. A screening-day account
must be valid for the host's clinic date. The admin creates staff accounts under
**Accounts**; see [account instructions](user-roles.md).

### Optional developer LAN check

On a computer with this project and Node already installed:

```bash
npm run check:lan -- http://192.168.68.50:3000 http://192.168.68.50:3001
```

Replace `.50` with the confirmed host address. This checks backend/database
reachability, whether the backend accepts that frontend origin, and the
live-update connection. Without supplied credentials it explicitly skips the
authenticated live-update check. It does not replace opening the frontend in a
browser. Running it from another computer tests the network path; running it only
on the host cannot prove a staff device's connection.

## 5. Check the local staff link

Use **HTTP** for these checks. The staff name follows the host's current LAN IP;
it does not point to the client device's `localhost`. See
[the address explanation](#http-the-local-name-and-localhost) before changing any
numeric links or frontend settings.

From a separate phone, tablet or computer connected to `VEASNA`:

1. Open <http://veasna.local:3000/health>. Expect `database: ok`.
2. Open **<http://veasna.local:3001>**.
3. Sign in and check that data loads, not just the login page.
4. Try at least one of each device/browser type you plan to distribute the link to.
5. If using the whole clinic area, recheck near each satellite/station.

The production backend answers for `veasna.local` using mDNS. The address is
provided by VEASNA on the host, rather than a purchased domain or a custom DNS
entry in the Deco. `.local` is the suffix defined for this form of local discovery
in [RFC 6762](https://www.rfc-editor.org/rfc/rfc6762.html).

### Settings that make the name work

In `apps/backend/.env.production`:

```env
ALLOW_LAN_ORIGINS=true
MDNS_NAME=veasna
```

`ALLOW_LAN_ORIGINS` controls which browser origins the backend accepts. It is not
a firewall and does not by itself limit who can reach the host's network ports.
Use the clinic network/firewall rules and app accounts for their respective roles.

In `apps/backend/.env`, retain the normal API port:

```env
PORT=3000
```

In `apps/frontend/.env.production`, leave `NEXT_PUBLIC_BACKEND_URL` **unset**.
There should be no active assignment; a commented example is fine:

```env
# NEXT_PUBLIC_BACKEND_URL is intentionally unset.
```

The browser then uses the hostname it opened, on backend port `3000`. Opening
`http://veasna.local:3001` uses `http://veasna.local:3000` for the backend; opening
the IP uses that IP on port `3000`.

Check `apps/frontend/.env.local`, `.env.production.local`, and shell environment
variables if the build still uses an old address. A higher-priority assignment can
override `.env.production`. Rebuild after changing a `NEXT_PUBLIC_` setting: stop
the app and run `npm run clinic` again **before** the clinic is in use.

### If the IP works but the name does not

1. Check startup output contains `Name: http://veasna.local:3000/health` and no
   `mDNS name ... unavailable` error.
2. Confirm UDP `5353` and local multicast are allowed between the host and client.
3. Ensure both devices use the main Wi-Fi and no guest/client isolation separates
   them. Check a VPN or third-party firewall is not rerouting/blocking LAN traffic.
4. If the host changed networks after starting, stop and restart VEASNA once after
   joining `VEASNA`, then retest. Old log addresses can refer to the former network.
5. Allow time for a stale cached name to expire; this app advertises a 120-second
   lifetime. Reload after reconnecting the client.
6. If that device/browser still cannot resolve `.local`, use a bookmark or a QR
   code for the confirmed numeric address. That avoids typing numbers and still
   requires no client installation.

Do not treat `.local` support as guaranteed on every Android/browser/OS version.
Keep the IP fallback available. Only one host on this network should announce the
name `veasna`; a second active host needs a different `MDNS_NAME`.

## 6. Distribute the tested staff link

Distribute the name after the separate-device checks pass. Copy this message to
your staff communication channel, or print it at each station:

```text
VEASNA clinic access

1. Connect to Wi-Fi: VEASNA
2. Wi-Fi password: veasna12345
3. Stay connected if the phone says there is no internet.
4. Open this address in your browser:
   http://veasna.local:3001
5. Sign in using the clinic-day account provided by the administrator.

No app download is needed. Bookmark the address after it opens.
Use the full http:// address, including :3001. HTTPS is not configured.
If an HTTPS/SSL error appears, check that the address starts with http://.
Keep using this named link if the host's numeric IP changes.
Keep connected to VEASNA while using the system.
```

If `.50` has been confirmed and reserved, the optional fallback line is:

```text
If the name does not open, use http://192.168.68.50:3001
```

Replace that line if the actual host address differs. Keep database passwords,
`JWT_SECRET` and the operator's TP-Link credentials out of the staff handout.
Share the screening-day username/password through the clinic's chosen process.

A QR code can encode the same full staff URL and be printed alongside it. No QR
code or separate app is required to use the typed link. Give staff the frontend
link on `3001`; the `/health` link is for operator troubleshooting.

## Troubleshoot in this order

| Symptom | Check and next action |
| --- | --- |
| `npm` or `node` is not found | This host is not prepared; install the supported runtime and dependencies while online, then reopen the terminal. See Appendix A. |
| Windows blocks `npm.ps1` | Try `npm.cmd run clinic` from PowerShell, or use Command Prompt. This uses npm's command wrapper without changing global script-execution policy. |
| `No project-local PostgreSQL cluster` | This checkout lacks `.local-postgres/data/PG_VERSION`. Complete Appendix A, or follow its existing-service branch. A clone alone does not contain a database. |
| `pg_ctl` cannot be found | Set `PG_BIN` to the installed PostgreSQL `bin` directory in `apps/backend/.env`; verify the executable exists. |
| Database startup fails | Inspect `.local-postgres/postgres.log`, the selected DB port, directory permissions and available disk space. Preserve the data directory. |
| macOS says `could not create shared memory segment` / `No space left on device` | Read the full PostgreSQL message; this can mean exhausted kernel IPC resources rather than disk space. Stop only database instances you own and no longer need, or have a developer inspect stale resources. Do not remove active shared memory allocations as a general setup step. |
| Production build fails | Read the first actual build error. The app stage will not start. Resolve the code/dependency/runtime issue; run package installation while online if required. |
| Port `3000` or `3001` is already in use | Find the existing listener. Use the intended running instance or stop its terminal cleanly before starting another copy. |
| Frontend exits with `EAFNOSUPPORT` | The frontend currently binds to `::`. Check that IPv6 is enabled, or have a developer use the IPv4 binding described in the [LAN troubleshooting guide](performance-and-lan.md#network-problems-and-fixes). |
| Host frontend works but host `/health` fails | Check backend startup output and `npm run db:status`. Verify `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` and password. |
| `/health` returns HTTP `503` or `database: unreachable` | PostgreSQL cannot be reached. Fix its process/connection settings, then restart the backend so startup schema checks run. |
| `/health` is OK but a page reports a missing table/column | Inspect migration warnings and verify initial schema setup. Health only checks a connection; a healthy response alone is not a complete schema check. |
| Host checks pass but another device cannot use the IP | Confirm its Wi-Fi, the host's current IP, host firewall, main-network membership and network profile. Keep the host awake. |
| IP frontend opens but login/data fails | Open the IP `/health`, check LAN CORS and inspect the build's backend address. With a single host and port `3000`, unset the production `NEXT_PUBLIC_BACKEND_URL`, then rebuild before use. |
| Name fails but IP works | Follow step 5's mDNS checks; keep a numeric bookmark as a device fallback. |
| Phone leaves VEASNA or Deco app cannot find the kit | Choose to stay on Wi-Fi without internet. If mobile-data fallback interferes, temporarily disable mobile data after completing TP-Link sign-in and reconnect to `VEASNA`. |
| Deco is not pulsing blue during a deliberate fresh setup | Follow the X20 reset procedure in step 2. Confirm power and allow boot/reset time. |
| Main Deco reports no internet but IP checks pass | Offline operation is working. Continue checking staff access and mesh coverage. |
| Satellite pulses red or a distant station loses access | Restore its mesh connection: move it closer, check power, and inspect its status in the Deco app. |
| Host no longer gets its previous IP | Recheck reservation, actual adapter/MAC, private-address rotation and whether the router was reset. Keep using the named staff link when local discovery works; update the numeric fallback only after verifying the new address. |
| Login says the screening day has ended | Check host date/time/time zone and the account's screening date. Use an account valid for the clinic day. |
| Browser reports an HTTPS/TLS error | This setup serves `http://veasna.local:3001`. Type the full HTTP URL; HTTPS has not been configured. |

Useful listener checks on **Mac**:

```bash
lsof -nP -iTCP:3000 -sTCP:LISTEN
lsof -nP -iTCP:3001 -sTCP:LISTEN
```

On **Windows PowerShell**:

```powershell
Get-NetTCPConnection -State Listen -LocalPort 3000,3001
```

These identify listeners; they are not instructions to terminate an unknown
process. Find the owning application/terminal before stopping it.

## Close the clinic and restart safely

1. Have staff finish their saves and check success messages.
2. In a second terminal in the project folder, take a backup:

   ```bash
   npm run backup
   ```

3. Copy a backup to a separate physical device, or give `npm run backup --` a USB
   destination. See [backend backups](../apps/backend/README.md#backups) for paths
   and recovery instructions.
4. Stop the app with `Ctrl+C` in the clinic terminal.
5. To stop this checkout's PostgreSQL cluster as well, run:

   ```bash
   npm run db:stop
   ```

The next start is `npm run clinic`. It reuses the database; it does not create a
fresh empty one. Keep `.local-postgres/`, `apps/backend/.env` and the backups when
updating the source. Use a database backup/restore when moving data between Mac
and Windows; do not copy a running PostgreSQL data directory between computers.

Before a trip, prove a backup restores:

```bash
npm run restore -- latest --check
```

The check restores into a temporary database and removes that temporary database;
it does not switch the app to it. Automatic backups help during operation, but
they remain on the host by default and are not a substitute for an off-host copy.
Take a backup before updating code that will run new migrations at startup.

## Appendix A: Prepare a new Mac or Windows host

Skip this appendix on a host that is already configured. These steps provision a
**new installation**; they are not part of every clinic startup.

### A1. Install tools and get the project while online

Install Git, a supported Node.js LTS release compatible with this project, and
PostgreSQL. The current frontend dependency requires Node `^18.18.0`, `^19.8.0`
or `>=20.0.0`; choose a currently supported LTS rather than an end-of-life release.
The prepared Mac uses PostgreSQL 18. The examples below use version 18 paths;
adjust `PG_BIN` to the version/location you actually installed.

- Mac: use your installed PostgreSQL distribution. The prepared Mac's binaries
  are in `/Library/PostgreSQL/18/bin`; Homebrew installations have different paths.
- Windows: the [PostgreSQL Windows download page](https://www.postgresql.org/download/windows/)
  links the installer. A typical binary directory is
  `C:\Program Files\PostgreSQL\18\bin`.

Verify the tools, then clone into your chosen parent directory:

```bash
git --version
node --version
npm --version
git clone https://github.com/ziheng119/veasna.git screening-application
cd screening-application
npm install
npm run setup:env
```

If you already have this checkout, use it rather than cloning into it again.
Choose a local folder with write permission and enough free space; keep the live
PostgreSQL data directory outside folders being synchronized while it runs.

### A2. Choose project-local PostgreSQL or an existing service

**For the exact `npm run clinic` workflow:** initialize a project-local cluster as
below on either OS. The helper controls only `.local-postgres/data`.

**If you deliberately use an existing PostgreSQL service:** prepare the database
using the [backend guide](../apps/backend/README.md#database-setup-first-time),
ensure the service is running, then use `npm run build` followed by `npm start`.
The current `clinic` command will still try to start a project-local cluster; it
does not detect or manage the Windows service automatically.

The examples for a **new** project-local cluster use port `5433`, so an installer
service already on `5432` can be left alone. Check `5433` is free first; select a
different free port if needed and use it consistently. The prepared Mac already
uses `5432`; retain its existing configuration. The database port does not change
the staff links on frontend `3001` and backend `3000`.

On Mac, check the example new-cluster port with:

```bash
lsof -nP -iTCP:5433 -sTCP:LISTEN
```

On Windows PowerShell:

```powershell
Get-NetTCPConnection -State Listen -LocalPort 5433 -ErrorAction SilentlyContinue
```

If another application is listening there, choose another free database port and
substitute it throughout A4–A6. Do not stop an unrelated service to claim its port.

### A3. Initialize a fresh project-local cluster

First verify `.local-postgres/data/PG_VERSION` is absent. If it is present, the
cluster already exists: inspect and reuse it, or use the backup/restore workflow.
Do not delete it to force initialization.

On **Mac**, from the project root:

```bash
export PG_BIN="/Library/PostgreSQL/18/bin"
mkdir -m 700 -p .local-postgres
"$PG_BIN/initdb" -D "$PWD/.local-postgres/data" --encoding=UTF8 --locale=en_US.UTF-8 --username=veasna_local_admin --auth=scram-sha-256 --pwprompt
```

On **Windows PowerShell**, from the project root:

```powershell
$veasnaPgBin = 'C:\Program Files\PostgreSQL\18\bin'
$veasnaDataPath = Join-Path (Get-Location).Path '.local-postgres\data'
New-Item -ItemType Directory -Path '.local-postgres' -Force | Out-Null
& "$veasnaPgBin\initdb.exe" -D $veasnaDataPath --encoding=UTF8 --username=veasna_local_admin --auth=scram-sha-256 --pwprompt
```

Enter and retain a new **local PostgreSQL administrator password** when prompted.
This is separate from the app's database password, the Wi-Fi password and the
VEASNA admin login. Windows uses its detected OS locale; UTF-8 encoding is explicit
on both platforms. Run the cluster as the same normal user that initialized it.
See PostgreSQL's [initdb reference](https://www.postgresql.org/docs/18/app-initdb.html).

### A4. Configure the cluster and backend environment

In `.local-postgres/data/postgresql.conf`, add or update these effective settings
for this new installation:

```text
listen_addresses = 'localhost'
port = 5433
```

Set the host's intended clinic time zone as well, for example
`timezone = 'Asia/Phnom_Penh'` for a Cambodian clinic. Ensure the OS clock/time zone
is correct too; the app uses the host's calendar.

In `apps/backend/.env`, fill these values. Replace every placeholder before
continuing:

```env
DB_USER=veasna_app
DB_HOST=127.0.0.1
DB_NAME=veasna_screening
DB_PASSWORD=REPLACE_WITH_APP_DATABASE_PASSWORD
DB_PORT=5433
PORT=3000
JWT_SECRET=REPLACE_WITH_A_LONG_RANDOM_SECRET
```

Add exactly one applicable `PG_BIN` line:

```env
# Mac example
PG_BIN=/Library/PostgreSQL/18/bin
```

```env
# Windows example; forward slashes work with the Node helper.
PG_BIN=C:/Program Files/PostgreSQL/18/bin
```

To generate a random hexadecimal secret, run this locally and keep the result
private. Generate separate values for the app's database password and JWT secret:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Retain the production settings from step 5: `ALLOW_LAN_ORIGINS=true`,
`MDNS_NAME=veasna`, and no active frontend `NEXT_PUBLIC_BACKEND_URL` assignment.
The environment files and `.local-postgres/` are ignored by Git. Limit file access
to the operator's account; on Mac, set the backend environment file to owner-only:

```bash
chmod 600 apps/backend/.env
```

Start the new cluster:

```bash
npm run db:start
npm run db:status
```

### A5. Create the application role and database

On **Mac**, open psql using the binary path from A3:

```bash
"$PG_BIN/psql" -h 127.0.0.1 -p 5433 -U veasna_local_admin -d postgres
```

On **Windows PowerShell**, in the terminal where `$veasnaPgBin` was set:

```powershell
& "$veasnaPgBin\psql.exe" -h 127.0.0.1 -p 5433 -U veasna_local_admin -d postgres
```

Use the local PostgreSQL administrator password. In psql, run:

```sql
CREATE ROLE veasna_app LOGIN CREATEDB;
\password veasna_app
CREATE DATABASE veasna_screening OWNER veasna_app;
\q
```

At `\password`, enter the **same app database password** saved in
`apps/backend/.env`. The database is owned by `veasna_app`, allowing it to create
and migrate tables; `CREATEDB` supports the restore-check workflow. The app role
does not need PostgreSQL superuser privileges.

If the role or database already exists, stop here and inspect it rather than
dropping it or resetting credentials blindly.

### A6. Load the initial schema only into the new empty database

Confirm this is the database just created in A5. In psql connected to
`veasna_screening`, `\dt` should show no application tables. If it contains records
or existing application tables, use the update/restore instructions instead.

Check from the project root on **Mac**:

```bash
"$PG_BIN/psql" -h 127.0.0.1 -p 5433 -U veasna_app -d veasna_screening -c 'SELECT current_database(), current_user;' -c '\dt'
```

On **Windows PowerShell**:

```powershell
& "$veasnaPgBin\psql.exe" -h 127.0.0.1 -p 5433 -U veasna_app -d veasna_screening -c 'SELECT current_database(), current_user;' -c '\dt'
```

Expect database `veasna_screening`, user `veasna_app`, and no application relations.
An unexpected name, an error, or any existing application table means stop and
inspect the target before proceeding.

**`apps/backend/db_setup.sql` contains `DROP TABLE ... CASCADE`. It must never be
rerun as a normal startup or recovery step on a database with clinic data.**

From the project root, on **Mac**:

```bash
"$PG_BIN/psql" -h 127.0.0.1 -p 5433 -U veasna_app -d veasna_screening -v ON_ERROR_STOP=1 --single-transaction -f apps/backend/db_setup.sql
```

On **Windows PowerShell**:

```powershell
& "$veasnaPgBin\psql.exe" -h 127.0.0.1 -p 5433 -U veasna_app -d veasna_screening -v ON_ERROR_STOP=1 --single-transaction -f apps/backend/db_setup.sql
```

The flags stop on SQL errors and run the file as one transaction. They do not make
the script safe to run against existing records; the empty-database check is still
required.

For a replacement host receiving an existing clinic backup, prepare the role and
connection first, then follow the [restore instructions](../apps/backend/README.md#backups).
The backup brings its schema and records; skip loading an initial empty schema.

### A7. Create the first app account and verify startup

For a fresh installation, run:

```bash
npm run setup:backend
```

This checks database/table access and creates or resets the fixed admin login to
`admin` / `admin12345`. Use it deliberately during initial setup; it is not part of
every clinic start and it can reset existing fixed-account credentials/state.
The admin creates screening-day staff accounts on the Accounts page.

Then run:

```bash
npm run clinic
```

Check there are no startup migration errors, complete steps 2–5, sign in, and take
and restore-check an initial backup. Installing packages, initializing PostgreSQL
and creating the database do not need to be repeated on subsequent clinic days.

## Owner review and field acceptance

The reference hardware is **Deco X20 (3-pack)**. Both Mac and Windows host paths
are documented. Command/environment descriptions were checked against the current
repository; reset/LED instructions were checked against the linked TP-Link sources.

Review status for the reference deployment:

| Check | Evidence/status |
| --- | --- |
| Mac production build and server startup | Successful in the supplied terminal log |
| Automatic backup creation | Successful backup reported in that log; this alone does not prove a restore |
| Initial setup backup restore check | Passed on the prepared Mac; repeat with current clinic backups before deployment |
| Browser access using a numeric LAN IP | Reported tested by the operator |
| `http://veasna.local:3001` from a separate staff device | Configured, but **not yet tested**; IP access does not verify mDNS |
| Windows host startup | Instructions reviewed; **not executed on Windows** |
| X20 recovery, current reservation and coverage across satellites | Field checks remain to be recorded |

A running frontend, a printed `Name:` line and a working numeric link are useful
checks, but they do not prove a phone can resolve the local name. Open the exact
HTTP named link and sign in on each intended device type before distributing it.

Before approving this guide for field use, record the following on the actual kit:

- [ ] Host OS and project folder recorded; fresh-host commands reviewed for that OS.
- [ ] Main X20 and both satellites identified and reachable.
- [ ] Wi-Fi is `VEASNA` and the agreed password works.
- [ ] Offline startup/setup behaviour and available skip wording checked in the installed Deco app.
- [ ] Host's actual IP and active adapter/MAC recorded; reservation verified.
- [ ] `npm run clinic` completes on the intended host without build/migration errors.
- [ ] Host frontend opens and backend health reports `database: ok`.
- [ ] A separate device reaches both frontend and backend by the confirmed IP.
- [ ] A separate device reaches both named links and signs in successfully.
- [ ] Each staff device type and mesh coverage area checked; fallback recorded where needed.
- [ ] A backup has been created, restore-checked and copied off the host.
- [ ] Staff handout reviewed and tested before distribution.

Record the tested details here:

```text
Date/time and clinic time zone:
Operator:
Host OS:
Host project folder:
Host adapter/MAC used:
Confirmed reserved IPv4:
Deco app / X20 hardware and firmware versions:
Device/browser combinations tested:
Named-link result:
Fallback link, if needed:
Backup file and off-host location:
Remaining issues:
```

## Encrypted backup and spare recovery

The optional five-minute encrypted pipeline, backup-only spare, Google Cloud Storage
uploader, admin **Backups** status page and manual takeover commands are documented
in the [backup and recovery operator guide](backup-recovery.md). With
`RECOVERY_ENABLED` unset/false, legacy local backup scheduling/retention stays in use.
Do not run clinic services or account setup on a paired spare.
