# Running on a local network

For a six-step walkthrough with the agreed Wi-Fi settings, Deco X20 reset/setup,
Mac and Windows host preparation, exact test links and a staff handout, see the
[developer and clinic setup guide](developer-setup-guide.md).

Veasna runs on one **host laptop** (server and database). Every other device
connects to it through the clinic's Wi-Fi. The Wi-Fi does **not** need internet or a
modem.

```text
          Deco mesh Wi-Fi (3 units, no internet needed)
     ┌──────────────────┼───────────────────────┐
 host laptop        frontend laptop         tablets / browsers
 192.168.68.50      192.168.68.51 (optional) open http://veasna.local:3001
 (veasna.local)     web app :3001            or http://192.168.68.50:3001
 server   :3000
 web app  :3001
 database (stays on the host)
```

Most clinics run the server and the web app together on the host. You can also run
extra copies of the web app on other laptops. They all use the same server, so
everyone sees the same queues.

The addresses in this guide (`192.168.68.x`) are what Deco routers hand out. Always
use the address your host laptop actually has (see step 2 below).

## Development and clinic settings

The same laptop can be used for development (everything on `localhost`) and for clinics
(devices on the Deco network) without editing settings in between. Each app has one
file per mode, chosen by the command you run:

| Command | Backend reads | Web app reads |
| --- | --- | --- |
| `npm run dev` | `apps/backend/.env.development`, then `.env` | `apps/frontend/.env.development` |
| `npm run build`, `npm start` | `apps/backend/.env.production`, then `.env` | `apps/frontend/.env.production` |

- `apps/backend/.env` holds what both modes share: the database, `JWT_SECRET` and
  `PORT`. A setting in the mode file wins over `.env`.
- The clinic network settings in this guide (`ALLOW_LAN_ORIGINS`, `MDNS_NAME`,
  `NEXT_PUBLIC_BACKEND_URL`) go in the **`.env.production`** files.
- **Don't put `NEXT_PUBLIC_BACKEND_URL` in `apps/frontend/.env.local`.** Next.js reads
  `.env.local` in both modes and lets it win, so development would use the clinic
  address too. `npm run build` and `npm run dev` warn if it's there.

Create any missing files from their templates (existing files are never changed):

```bash
npm run setup:env
```

The templates (`*.example`) are in git; your own files are not. The development
templates are ready to use. The backend's startup log says which files it read, e.g.
`production settings from .env.production + .env`.

## One-time setup

### 1. Set up the Deco routers

The clinic kit is three **TP-Link Deco X20 (AX1800)** units. They provide one
Wi-Fi network for offline clinic operation. Prepare the Deco app/account while
online; first-time setup behaviour can vary with app and firmware version. See the
[X20 setup and recovery steps](developer-setup-guide.md#2-set-up-the-deco-wi-fi-on-the-operators-phone)
for the one-second pin reset, pulsing-blue indication and offline setup fallback.

1. On a phone, install the **Deco** app (App Store or Google Play) and sign in with a
   TP-Link ID while internet is available.
2. Plug **one** Deco into power. This becomes the main Deco. Leave its Ethernet ports
   empty.
3. In the app, add the X20 and follow the prompts. Choose **Dynamic IP** for this
   offline kit. If the internet test fails, continue without it when offered;
   use the full guide's temporary upstream setup fallback if the app refuses.
4. Set Wi-Fi name **VEASNA** and password **veasna12345**.
5. Make sure the main Deco runs in **Router** mode, not Access Point mode
   (*More → Advanced → Operation Mode*). Router mode supplies DHCP for the isolated
   kit; Access Point mode relies on another network device to supply addresses.
6. Plug in the other two Decos, about halfway between the main Deco and the far end
   of the clinic, and add each one in the app (*+ → Add Deco*). They link to the main
   Deco wirelessly. Confirm mesh membership and test access near each unit.
   An offline internet warning alone does not prove the LAN is broken.
7. Connect staff devices to the **main** Wi-Fi name, not a guest network. Guest
   networks stop devices from reaching each other.

> The app's wording changes between versions. If a menu name differs, look for the
> closest match.

### 2. Set up the host laptop

1. **Connect the host to the Deco Wi-Fi.** Keep it near a Deco. A cable from the host
   to any Deco Ethernet port is more reliable than Wi-Fi, if you have one.

2. **Find the host's IP address.** On Windows, open PowerShell and run `ipconfig`.
   Under *Wireless LAN adapter Wi-Fi* (or *Ethernet adapter* if cabled), read:

   ```text
   IPv4 Address. . . . . . . . . . . : 192.168.68.50    <- the host's address
   Default Gateway . . . . . . . . . : 192.168.68.1     <- the main Deco
   ```

   Check the active adapter received an address, subnet mask and gateway for the
   Deco network. A self-assigned `169.254.x.x` address indicates DHCP did not supply
   the expected lease. Other subnets can be valid; do not assume every network is
   `192.168.68.x` or decide subnet membership from the first three numbers alone.

3. **Reserve that address for a consistent IP fallback.** Use the Deco app, as described
   in [giving the host a fixed address](#giving-the-host-a-fixed-address). Without
   a reservation, the host can receive a new IP and saved numeric links can stop
   working. The `veasna.local` name can follow the new IP when local discovery works.

4. **Make the network Private and open the ports.** In Windows *Settings → Network &
   internet → Wi-Fi → (the Deco network)*, set the profile to **Private**. Then, in
   PowerShell **as administrator**:

   ```powershell
   New-NetFirewallRule -DisplayName "Veasna" -Direction Inbound -Protocol TCP -LocalPort 3000,3001 -Action Allow -Profile Private
   ```

   Use the `PORT` from `apps/backend/.env` if it isn't `3000`. Do the same on any
   extra frontend laptop (it only needs `3001`). For the `veasna.local` name, also
   allow mDNS on the host:

   ```powershell
   New-NetFirewallRule -DisplayName "Veasna name (mDNS)" -Direction Inbound -Protocol UDP -LocalPort 5353 -Action Allow -Profile Private
   ```

5. **Tell the web app where the server is.** If the web app runs on the host and the
   server uses port `3000`, leave `NEXT_PUBLIC_BACKEND_URL` unset in
   `apps/frontend/.env.production` (the default from `npm run setup:env`). Browsers then use the address they opened the app on, so
   it keeps working if the host's address changes. Otherwise, use the host's address and
   the server's `PORT`:

   ```env
   NEXT_PUBLIC_BACKEND_URL=http://192.168.68.50:3000
   ```

6. **Let devices on the clinic network connect to the server.** In
   `apps/backend/.env.production` (these are its defaults):

   ```env
   ALLOW_LAN_ORIGINS=true
   MDNS_NAME=veasna
   ```

   `MDNS_NAME` lets devices use `http://veasna.local:3001` instead of the IP (see
   [using a name instead of the IP](#using-a-name-instead-of-the-ip)). Leave it empty
   to turn the name off.

   `ALLOW_LAN_ORIGINS` permits browser origins using private IPs or `.local` names.
   It is not a firewall and does not control network reachability. Keep the host
   ports limited to the intended LAN. To allow only specific browser origins,
   leave it `false` and list them:

   ```env
   NEXT_PUBLIC_FRONTEND_URL=http://192.168.68.50:3001,http://192.168.68.51:3001
   ```

   Keep the backend's `DB_HOST=localhost` or `127.0.0.1`. Separately configure
   PostgreSQL's `listen_addresses='localhost'`; the client setting alone does not
   control the database server's network listener.

7. **Build the app:**

   ```bash
   npm run build
   ```

   An explicitly configured `NEXT_PUBLIC_BACKEND_URL` is fixed into the build.
   When unset, the browser chooses its page's hostname on backend port `3000`.
   Rebuild after changing a production frontend setting or updating the code.

### 3. Connect staff devices

Tablets and other laptops only need a browser:

1. Join the Deco Wi-Fi (the main network, not guest).
2. Open `http://veasna.local:3001` and bookmark it. **Android tablets:** use the host's
   IP instead, e.g. `http://192.168.68.54:3001`; see [Android tablets](#android-tablets).
3. **Macs using Chrome:** the first time, macOS asks whether Chrome may find devices on
   local networks. Click **Allow**. If someone clicked Don't Allow, Chrome shows
   `ERR_ADDRESS_UNREACHABLE` for every address, while Safari still works (see
   [Macs and Chrome](#macs-and-chrome)).

Nothing needs installing or configuring on them.

**Connect page.** `http://veasna.local:3001/connect` (also linked from the sign-in page
as "Connecting another device? Help") shows the links for the clinic Wi-Fi, with the
host's current IP, and the steps for each kind of device. It opens without signing in.
Print it before the clinic opens with **Print this as a card** and put it up where staff
set up devices.

**Optional extra frontend laptop.** To run a copy of the web app on another laptop
with the project installed, set its `apps/frontend/.env.production` to the **host's**
address (`NEXT_PUBLIC_BACKEND_URL=http://192.168.68.50:3000`), open port `3001` in
its firewall (step 2.4), then `npm run build` and `npm run start:frontend` there. Staff
can then also use `http://<that laptop's IP>:3001`. For the desktop window, set
`DESKTOP_FRONTEND_URL` in `apps/desktop/.env` to a web app address such as
`http://192.168.68.50:3001`.

## Each clinic day

1. **Power on all three Decos** and confirm `VEASNA` Wi-Fi and mesh connectivity.
   Connect the host and check its current or reserved address (e.g.
   `192.168.68.50`). Use `ipconfig` on Windows or the Mac adapter settings described
   in the [setup guide](developer-setup-guide.md#3-connect-computers-and-devices-to-veasna).
2. **Check the host's date, time and time zone** (for Cambodia: `Asia/Phnom_Penh`, UTC+7).
   Without internet the clock is not corrected automatically. Today's queue and the
   date on new visits come from the host's clock. Other devices use the host's date as
   well (for referral dates, printing "Today", ages and analytics) and show a yellow
   warning bar when their own clock is more than 5 minutes off the host's. Correct that
   device's clock when you see it; its records are still dated correctly meanwhile.
3. **Keep the host plugged in** and stop it from sleeping.
4. **Start Veasna** from the project folder. For the prepared project-local database:

   ```bash
   npm run clinic
   ```

   This starts PostgreSQL, rebuilds the frontend and starts production services.
   On an unchanged, already-built installation, `npm run db:start` followed by
   `npm start` skips the rebuild. For a separately managed PostgreSQL service,
   start that service first and use `npm start` with an existing current build.

   It prints the addresses to use, such as `LAN: http://192.168.68.50:3000/health`
   and `Name: http://veasna.local:3000/health`. If PostgreSQL starts slowly, the
   backend retries 30 times with two-second pauses; connection timeouts can make
   this take longer than a minute. If the server or the web app crashes, it is
   restarted after 3 seconds (the log shows `restarted`) and the other keeps running;
   devices reconnect by themselves. Ctrl+C stops both.
5. **Check from one staff device** (see below), then sign in on each device at
   `http://veasna.local:3001` (or `http://192.168.68.50:3001`).

Use the production app during clinics. Development mode (`npm run dev`) prepares
each page the first time it is opened, which can make pages slow. Complete builds
before staff begin using the app; stop the app before rebuilding an installation
that was already running.

## Check each device

The quickest check: open `http://192.168.68.50:3000/health` in the device's browser.

| What you see | Meaning |
| --- | --- |
| `"database": "ok"` | A database query succeeded. Check startup migration warnings and verify the frontend, sign-in and local name separately. `realtimeClients` counts connected live-update clients. |
| `"database"` not ok / HTTP 503 | Server is up but PostgreSQL isn't. Start PostgreSQL, then restart Veasna. |
| Page doesn't load | Wrong IP, device on another network (or the Deco guest network), or the firewall is blocking port `3000`. |

For a full check from a laptop with the project installed:

```bash
npm run check:lan -- http://192.168.68.50:3000 http://192.168.68.51:3001 dec13village <password>
```

Use any active account, such as that day's screening-day account. The old shared
`user` account is disabled, so it can't be used here.

It checks, without changing anything: that the server and database are reachable, that
this web app address is allowed, and that live updates connect for a signed-in user.
Anything that fails comes with a suggested fix.

## When something goes wrong

| Problem | What to do |
| --- | --- |
| A device opens the web app but can't sign in or load data | Its web app address is missing from `NEXT_PUBLIC_FRONTEND_URL`. Add it or set `ALLOW_LAN_ORIGINS=true`, then restart. The server log names the address it refused. |
| Nothing loads on any device, but works on the host | The host's address changed, or its network is set to Public. Check `ipconfig` against `NEXT_PUBLIC_BACKEND_URL` (rebuild if it differs), reserve the address in the Deco app, and set the network to Private (setup step 2). |
| The host's IPv4 address starts with `169.254` | It isn't getting an address from the Decos. Check the main Deco is in Router mode and its light is solid, then reconnect the Wi-Fi. |
| A staff device tries to reach `localhost` | Check whether the production build has `NEXT_PUBLIC_BACKEND_URL` explicitly set to `localhost`, including in `.env.local`, `.env.production.local` or the shell. With one host and backend port `3000`, unset that override and rebuild. |
| Today's queue is empty or shows yesterday's patients | The host's date or time zone is wrong. Fix the clock and time zone, then restart Veasna. |
| "Too many requests" (HTTP 429) on a busy day | Raise `API_RATE_LIMIT_MAX` in `apps/backend/.env` (default 5000 per device every 15 minutes) and restart. |
| A page shows **Retry page** | The connection to the host dropped, or the app was rebuilt. Check the network, then press Retry. Save any unsaved work you can see first. |
| An amber bar: "Can't reach the host laptop since ..." | The Wi-Fi dropped or the host is restarting. Carry on typing: it is kept on the device. Lists and forms reload by themselves once the bar is back to normal; then save. See [when the Wi-Fi is weak](#when-the-wi-fi-is-weak). |
| "Couldn't load the ... notes. Trying again…" | The form's saved record didn't load. It keeps trying by itself and opens once the host answers; until then it can't be saved, so nothing typed can replace notes this device hasn't seen. |
| A save says the host "took too long to answer" or "couldn't be reached, so this may not have been saved" | The device waited 20 seconds with no answer, or the Wi-Fi dropped. The host may still have saved it: check the record (or the queue) before entering it again. A patient registration can simply be submitted again; the host won't add the patient twice. |
| "Unable to verify page access" | The device opened the app (or signed in) while it couldn't reach the host, and 3 tries failed. Check the Wi-Fi, then press Retry. Once the host has confirmed the account, changing page during a Wi-Fi drop keeps showing the page instead. |

### When the Wi-Fi is weak

Veasna never needs the internet: everything runs between the devices, the Decos and the
host laptop. What a weak or dropping Wi-Fi link to the host does, and what keeps working:

- **An amber bar appears** under the top bar with "Can't reach the host laptop since 10:42"
  while live updates are lost. It goes away by itself when the host answers.
- **Typing is never lost.** Every station form, the registration form and the referral
  details keep unsaved typing on the device (drafts), through a dropped connection, a
  sign-out or a reload.
- **Loads try again by themselves.** A request that loses its connection is sent once
  more after a second. A list that couldn't reload tries again after 3, 10 and then every
  30 seconds, and keeps showing its last rows meanwhile. A form whose record didn't load
  tries again after 2, 5, 10 and then every 20 seconds, and can't be saved until it has
  loaded. On reconnecting, everything reloads.
- **Changing page keeps working** for an account the host has already confirmed.
- **Saves are not queued.** A save while the host can't be reached fails with a message
  instead of waiting; press Save again once the bar is normal. If the answer to a save
  was lost, saving again is safe: a registration or dispense isn't repeated, and a form
  isn't refused as "saved on another device" because of its own earlier save.
- **Avoid reloading the page** while the bar is amber. The page comes from the host, so
  the browser can't show it until the host answers; drafts are still kept.

Losing the router or the host stops all saving and loading on every device. `npm start`
restarts the server by itself if it crashes; devices reconnect on their own.

## Giving the host a fixed address

Every device reaches Veasna through the host laptop's address. The Decos hand out
addresses automatically (DHCP), and without a reservation the host can get a
different one after a restart. Reserve it once:

1. Connect the host to the Decos the way it will be used at clinics (Wi-Fi or cable).
   Wi-Fi and the cable count as two different devices, each with its own address.
2. On the host, turn off random hardware addresses for the Deco network: *Settings →
   Network & internet → Wi-Fi → Manage known networks → (the Deco network) → Random
   hardware addresses: Off*. Also turn off the main *Random hardware addresses*
   switch on the *Wi-Fi* page. Otherwise Windows changes the laptop's hardware (MAC)
   address, and the Decos treat it as a new device and ignore the reservation.
3. Reconnect the Wi-Fi, then run `ipconfig /all`. For the adapter in use, note the
   *IPv4 Address* (e.g. `192.168.68.50`) and the *Physical Address* (e.g.
   `7C-DE-72-C4-B7-CA`).
4. Connect your phone to the **Deco Wi-Fi** and open the Deco app. Without internet,
   the app can only reach the Decos through their own Wi-Fi. If the phone warns that
   the network has no internet, choose to stay connected, and turn off mobile data
   while you use the app.
5. In the app, open *More → Advanced → Address Reservation* and tap **+**. Pick the
   host laptop from the list (match the physical address from step 3), keep the
   address it has now, and save.
6. Make the reservation take effect: in PowerShell run `ipconfig /release`, then
   `ipconfig /renew` (or turn the Wi-Fi off and on). Check that `ipconfig` shows the
   reserved address.
7. Restart the main Deco and the host once, and check that the address stays the same.

If the clinic sometimes uses a cable, reserve the laptop's Ethernet adapter too. It
gets a different address, so either always use the same connection or use the
`veasna.local` name, which follows whichever address the host has.

Prefer automatic DHCP with a router reservation over manually entering a fixed
address on the laptop. If a reservation is unavailable, keep DHCP and use the
tested local name. A developer should plan the DHCP range and exclusions before
introducing a manually assigned address, to avoid future address conflicts.

## Using a name instead of the IP

Devices can open **`http://veasna.local:3001`** instead of typing the host's IP. The
host announces this name on the local network itself (mDNS, also called Bonjour);
this setup does not rely on a custom DNS entry in the Deco. No DNS server or
internet is needed for that discovery. With discovery working, the name can follow
the host's address changes. Keep an address reservation for the IP fallback on
devices where names don't work.

**Use `http://veasna.local:3001`. HTTPS is not configured, so
`https://veasna.local:3001` will not work.** Keep the port `:3001` in the address.

The HTTP app cannot automatically redirect an HTTPS typo: the browser needs to
establish HTTPS before it can receive a redirect. Supporting trusted HTTPS on
`.local` would require certificate setup on staff devices. This deployment keeps
HTTP and recommends a bookmark or QR code for the exact staff link. See
[HTTP and HTTPS support](developer-setup-guide.md#http-and-https-support).

The name resolves to the host's **current LAN IP**. For example, if that address
changes from `192.168.68.52` to `192.168.68.50`, staff can keep the same named link
while mDNS discovery works. Allow a reload or cache expiry after an address change.
This depends on the frontend finding the backend by the same hostname, as described
in step 2 below.

`localhost` is different: it always means the device running the browser. It is a
useful shortcut on the host laptop, but on a phone it refers to the phone.
`veasna.local` does not depend on `localhost`.

Keep VEASNA running and all devices on the clinic network. A normal router reboot
preserves reservations; a factory reset of the main Deco clears its network
settings and requires reconfiguration and fresh access checks. The staff name can
remain the same afterwards even if the host receives another IP.

1. In `apps/backend/.env.production`, set the name and allow LAN origins (the defaults):

   ```env
   MDNS_NAME=veasna
   ALLOW_LAN_ORIGINS=true
   ```

   Each host on the same network needs its own name (e.g. `veasna-clinic2`).

2. In `apps/frontend/.env.production`, leave `NEXT_PUBLIC_BACKEND_URL` **unset** (delete
   it or comment it out), then run `npm run build`. The web app then finds the server
   at whatever address the browser used, name or IP, on port `3000`. This needs the
   backend's `PORT` to be `3000`. If you keep `NEXT_PUBLIC_BACKEND_URL` set to the
   IP, the name still opens the web app, but the IP must not change.

3. Allow **UDP port 5353** through the host's firewall (setup step 2.4).

4. Restart Veasna. The startup log shows `Name: http://veasna.local:3000/health`.
   Open that address on a staff device to check it.

| Device | `.local` names |
| --- | --- |
| Windows, macOS, iPhone, iPad | Usually supported; test the actual OS/browser, local-network permissions and multicast path. On a Mac, Chrome needs local network access (see below); Safari doesn't. |
| Android | Often not supported ("DNS address could not be found", `DNS_PROBE_STARTED`). Use the IP ([Android tablets](#android-tablets)). |
| Linux | Requires a working mDNS resolver, such as Avahi. Test the actual device. |

### Android tablets

Use the IP address, not `veasna.local`. Android tablets often can't
look up `.local` names: Chrome shows "This site can't be reached … DNS address could not be
found" (`DNS_PROBE_STARTED`). The request fails on the tablet before it reaches the host, so
nothing on the host can fix it, and turning off Private DNS doesn't help. Instead:

1. Find the host's current address in the **host terminal**: the startup log shows it on
   the `LAN:` line, e.g. `LAN: http://192.168.68.54:3000/health`. The address is not
   reserved in the Deco app, so it can change; check it each clinic day.
2. On the tablet, open that address with port `3001`, e.g. `http://192.168.68.54:3001`
   (the host's address at the December 2026 clinic), and add it to the home screen.

For any other connection issues, consult Brendan.

### Macs and Chrome

macOS lets an app reach devices on the local network only after it has been allowed to.
Safari is always allowed. Chrome asks once: "Google Chrome would like to find devices on
local networks". If someone clicks **Don't Allow**, Chrome can't reach the host by name
or by IP and shows `ERR_ADDRESS_UNREACHABLE` (or `DNS_PROBE_FINISHED_NO_INTERNET` for
`veasna.local`). Nothing on the host can change this, because the request never leaves
that Mac.

To fix it on that Mac:

1. Open `http://veasna.local:3001/connect` in **Safari** and click **Open Privacy &
   Security settings**, or open System Settings → Privacy & Security yourself.
2. Click **Local Network** and turn on **Google Chrome**.
3. Quit Chrome (Cmd+Q) and open it again.

On macOS 26 the button stops at Privacy & Security; older versions may open the Local
Network list directly.

## Keeping the connection stable

- **Use a cable for the host** if you can, plugged into the main Deco. Otherwise
  keep the host close to a Deco.
- **Stop the host sleeping:** in *Settings → System → Power*, set it never to sleep or
  turn off the screen when plugged in. In *Device Manager → Network adapters →
  (Wi-Fi adapter) → Power Management*, untick *Allow the computer to turn off this
  device to save power*.
- **Avoid restarts during clinics:** set Windows Update *active hours* to cover clinic
  hours, or pause updates over the clinic days.
- **Keep the network Private.** Windows can ask again after the Deco network is reset,
  and a Public network blocks every other device (setup step 2.4).
- **Power on the Decos before the host** where practical. Confirm mesh connectivity
  and that the host received its expected address; LED colour alone is insufficient.

## Network problems and fixes

| Problem | Cause | Fix |
| --- | --- | --- |
| The host gets a different IP even though it is reserved | Windows is using a random hardware address, so the Decos see a new device | Turn off random hardware addresses ([fixed address](#giving-the-host-a-fixed-address), step 2), then release and renew. |
| The reservation is saved, but `ipconfig` still shows the old IP | The old address is still leased to the host | Run `ipconfig /release`, then `ipconfig /renew`, or reconnect the Wi-Fi. |
| Works on Wi-Fi but not on the cable (or the other way round) | Each adapter has its own address | Reserve both adapters, or use `veasna.local`. |
| The Deco app can't find the Decos at the clinic | The phone is using mobile data because the Wi-Fi has no internet | Connect to the Deco Wi-Fi, stay connected without internet, and turn off mobile data. |
| Two devices keep dropping off | They have the same address, usually because one was typed in manually in Windows | Set both back to automatic (DHCP) and use an Address Reservation instead. |
| `veasna.local` doesn't load, but the IP does | The device doesn't support `.local` names (most Android tablets), UDP 5353 is blocked on the host, or `MDNS_NAME` is empty | Use the IP on that device ([Android tablets](#android-tablets)). On the host, add the mDNS firewall rule and check the startup log shows `Name:`. |
| On a Mac, Safari opens the app but Chrome shows `ERR_ADDRESS_UNREACHABLE` (or `DNS_PROBE_FINISHED_NO_INTERNET`) | Chrome was refused local network access on that Mac | Turn on Chrome in System Settings → Privacy & Security → Local Network, then quit and reopen Chrome ([Macs and Chrome](#macs-and-chrome)). |
| `veasna.local` opens another clinic's laptop | Two hosts on one network use the same `MDNS_NAME` | Give each host its own name, e.g. `veasna-clinic2`. |
| `veasna.local` opens the web app, but sign-in or data fails | `NEXT_PUBLIC_BACKEND_URL` points at an old IP, or `ALLOW_LAN_ORIGINS` is `false` | Unset `NEXT_PUBLIC_BACKEND_URL` in `apps/frontend/.env.production` and rebuild, and set `ALLOW_LAN_ORIGINS=true` in `apps/backend/.env.production`. |
| `npm run dev` talks to the clinic IP, or a clinic build to `localhost` | `NEXT_PUBLIC_BACKEND_URL` is set in `apps/frontend/.env.local`, which wins in both modes | Move it to `.env.development` or `.env.production` ([development and clinic settings](#development-and-clinic-settings)). |
| The first `veasna.local` visit from Windows takes about 10 seconds | The host has no IPv6 address, and Windows waits for one | Leave IPv6 turned on in the host's Wi-Fi adapter settings, or use the IP. |
| Startup log says `mDNS name veasna.local unavailable` | Another program holds UDP port 5353 and won't share it | Devices can still use the IP. Close other Bonjour/mDNS software and restart Veasna. |
| `npm start` fails with `EAFNOSUPPORT` for the web app | IPv6 is turned off on the host | Turn IPv6 back on, or change `-H ::` to `-H 0.0.0.0` in `apps/frontend/package.json`. |
| Devices drop off when moving between Decos | Some older devices handle the Decos' Fast Roaming badly | Try turning off *More → Advanced → Fast Roaming* in the Deco app. |

## Technical notes

- The server and live updates share port `3000` and use the same allowed-address
  rule. Live updates use WebSockets, and fall back to ordinary HTTP if a network
  blocks WebSockets.
- A live notice carries only the id of the visit that was saved (or nothing when a
  save names no visit), never patient data. Devices then reload the lists, and any
  open form for that visit, through the usual signed-in requests.
- **Being seen.** Each device tells the host which patient it has open on a station page
  (`patient:open`: the visit id, the station, and at Consult the doctor's name). The
  host keeps that list in memory only and sends it to every device (`patients:open`).
  Queue cards then show **With Dr Lim Huai Yang** or **Being seen** on the station queues, and on
  Registration's queue (with the station when it isn't where the patient is waiting), so
  ushers don't call a patient who is already in with someone. An entry goes when the
  patient is closed, the page is left, or the device's connection drops. While a device
  can't reach the host it shows no one as being seen rather than an old list.
- The backend connects to PostgreSQL locally. Set the database server's
  `listen_addresses='localhost'` to keep its listener local; `DB_HOST` is only the
  backend client's destination setting.
- The server and web app listen on IPv4 and IPv6. The `.local` name hands out both
  the host's IPv4 and IPv6 address, because Windows waits about 10 seconds when a name
  has no IPv6 address. Only addresses on the asking device's network are given out, so
  virtual adapters (WSL, Hyper-V) are left out (`apps/backend/config/mdns.js`).
- `ALLOW_LAN_ORIGINS=true` also accepts `.local` names, which only resolve on the
  local network.
- `ALLOW_LAN_ORIGINS=true` accepts browser origins using loopback/private IPs
  (`10.x`, `172.16–31.x`, `192.168.x`) and `.local` names. CORS does not restrict
  network reachability. Clinical API routes require a signed-in account; login
  and health checks are available before sign-in.
- Each save makes every connected device reload the lists it is showing (about 2–3
  requests each). Unchanged lists answer with a short "not modified" (HTTP 304), so
  this stays light on the network.
- Sign-in attempts are limited to 30 per device every 15 minutes, separately from
  `API_RATE_LIMIT_MAX`.
- Server-side permissions apply on every request, whatever the page shows.
- Clinic builds are kept in `.next-production` and development builds in `.next`.
  App fonts are served from local files on the host, so they need no internet fetch.
- Pages only preload the links shown on screen, so slow networks aren't flooded.

### Finding the cause of slowness

With a clinic build (`npm start`), on a second device:

1. In the browser's Network tools, compare page and script load times with server
   request (`/api/...`) times.
2. Slow scripts point to a weak network or busy host; slow `/api` requests point to the
   server or database.
3. Check status codes: 401/403 are sign-in or permission problems, 429 is the rate limit.
4. Unplug the router's internet while keeping the local network. Sign-in, navigation,
   live queue updates between two devices and saving should all still work.
5. Disconnect one device from the network. It should show that it's disconnected, then
   show fresh queues after reconnecting.

## Encrypted backup and spare recovery

The optional five-minute encrypted pipeline, backup-only spare, Google Cloud Storage
uploader, admin **Backups** status page and manual takeover commands are documented
in the [backup and recovery operator guide](backup-recovery.md). With
`RECOVERY_ENABLED` unset/false, legacy local backup scheduling/retention stays in use.
Do not run clinic services or account setup on a paired spare.
