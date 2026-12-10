# To do

Open items found during testing. Tick them off or remove them when done.

## Chrome on a staff Mac: DNS error at http://veasna.local:3001

**Seen on:** a staff Mac that is not the host. Safari on the same Mac opens the app; Chrome shows a
DNS error. Chrome and Safari both work on the host laptop.

**What it points to:** both browsers look up `.local` names through the same macOS service, so if
Safari gets an answer, the host's name broadcast (`apps/backend/config/mdns.js`) is reaching that
Mac. Something on that Mac stops Chrome from using it. The likeliest cause is macOS's Local
Network permission: Safari doesn't need it, but Chrome does.

**Checks on the failing Mac** (in order; stop when Chrome works):

- [ ] **Local Network permission:** System Settings → Privacy & Security → Local Network → switch
      on **Google Chrome**. Quit Chrome fully (⌘Q) and reopen `http://veasna.local:3001`.
- [ ] **Secure DNS:** `chrome://settings/security` → "Use secure DNS". If it names a specific
      provider, turn it off or set it to the current provider, then try again.
- [ ] **Chrome's DNS cache:** `chrome://net-internals/#dns` → **Clear host cache**, then try again.
- [ ] **The IP address:** open `http://<host IP>:3001` in Chrome (the host's terminal shows the IP
      at startup).
  - IP works but the name doesn't: only the name lookup is blocked (the first two checks).
  - IP fails too: Chrome can't reach the local network at all (Local Network permission).
- [ ] If none of these fix it, note Chrome's exact error code (e.g. `ERR_NAME_NOT_RESOLVED`) and
      the macOS version, and look into the responder in `apps/backend/config/mdns.js`.

**Afterwards: update the docs** with the check that fixed it:

- [ ] README, in the section on opening the app at `http://veasna.local:3001`: add the
      Chrome-on-Mac steps.
- [ ] `docs/performance-and-lan.md`: add them to the troubleshooting section, and change the
      browser table (it says only that macOS "usually" supports `.local` names) to note that Chrome,
      Edge and Firefox on macOS need the Local Network permission.

## Confirm on the clinic laptop: families saved by non-admin accounts

Fixed on main on 26 Nov (commit 9790d6b: grouping families counts as "Edit today's queue"). It
was reported as still failing, probably on a laptop running an older copy.

- [ ] On the host, pull the latest main and start with `npm run clinic` (it rebuilds the app).
- [ ] Sign in with a non-admin account that has "Edit today's queue", group two patients in
      Today's Queue, and turn the "Group families" switch off: it should save. Then register
      another patient.
