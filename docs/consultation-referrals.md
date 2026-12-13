# Consultation referrals

Doctors write referrals from the Consultation page. A referral can be signed on
screen (or with an uploaded picture of a signature), printed on its own, or printed
together with other saved referrals: for a day, a period or every date.

## The Consultation page

On a wide screen, the left column shows the **Patient Snapshot** and **Triage
Summary** (each scrolls separately). **Consultation Notes** fills the rest. On smaller
screens, the notes appear below the summaries.

The notes and the conditions addressed save themselves a moment after you stop typing or
ticking; the line beside **Save & next** says "Saving…", then "Saved" with the time. If the
host laptop can't be reached it says so, keeps what you typed on this device and tries again.
Opening another patient first still saves what you typed.

**Which doctor.** A screening day's account is shared by every doctor, so the account can't
say who wrote the notes. The first time notes are saved on a laptop each clinic day, it asks
**Who are you?** and lists the doctors from **Referral doctors** on the Station data page
(the same names as the referral letter); the doctor taps their name, with nothing to type.
The choice is kept on that laptop for that day only, not on the account, and is sent with
every save. The notes show **Seen by Dr Lim Huai Yang** above them, and so does the visit's
Consultation tab on Patient Details, so ushers and later stations can see which doctor to
ask. When a second doctor saves the same notes, both are kept ("Dr Lim Huai Yang, Dr Nadia
Wong"). **You: Dr Lim Huai Yang (change)** picks another name, e.g. when doctors swap
laptops. **Not now** leaves the notes unsaved on that device. Autosave then stops asking for
that patient, but **Save & next** asks again.

Below the notes, **Create referral** is on the left. It reads **Edit referral** once the
visit has a saved referral. On the right, **Save & next** finishes the patient: it saves
anything not yet saved and sends them on. Above it, **This visit** lists what the visit
has so far (prescriptions, Physiotherapy, the hospital referral), and what is still
needed to finish: notes, and the conditions ticked (or **None of the listed
conditions**). Each
visit has at most one referral. Switching to another patient starts a fresh form, so
a draft never carries over to the wrong patient.

When Dental ticked **Referral needed**, the Dental notes card says so and has **Write
referral from these notes**: it opens a new referral with the Dental notes as the reason
(and ticks a dental destination, if the Station data page lists one). Once the visit has
a referral it reads **Open the referral**.

## Writing, signing and printing a referral

1. Press **Create referral** (or **Edit referral**). Choose the destinations and fill
   in the details. Under **Referral date**, choose the day the patient goes to the hospital:
   **16 December 2026** or **17 December 2026** (none is chosen to start with). The days are
   fixed in the code (`REFERRAL_DATES` in `apps/frontend/src/constants/referral.ts`); change
   them there for the next clinic trip. **Condition / illness** grows as you type, so all of
   it stays visible. **Reason for referral** takes up to 1,200 characters in a tall box, with a
   count under it, so the letter stays on one page (1,340 fit on a letter with every field
   filled; the rest is room for line breaks. A long list of short lines can still push the
   letter onto a second page).
   The destinations are the places patients are sent outside the screening on referral
   days: **Preah Ang Duong Hospital** and **Samdech Ov Referral Hospital** (changed on the
   [Station data](station-data.md) page). An optician is not a destination here: Partner NGO
   ticks **Suspected myopia** → **Send to optician** under the eye readings, and those patients are listed under
   **Optician referrals** on [Analytics](analytics.md). Saved referrals that name Optician
   keep it. Physiotherapy isn't a
   destination: it is part of the screening, so the doctor ticks **Refer to physiotherapy
   station** on the Consult page instead. Dental and the partner NGO are indicated at
   Triage.
2. Under **Doctor's name**, choose the doctor writing the referral: Dr Lim Huai Yang,
   Dr Nadia Wong, Dr Ellie Choi or Dr Rayal Dy (also changed on the Station data page,
   under **Doctors on referral letters**). This name is printed under the signature.
3. Sign in the signature box with a mouse, finger or stylus, or press **Upload
   signature** to use a picture of your signature (see below). **Clear signature** lets
   you start again. Editing other fields doesn't remove the signature.
4. **Save referral** saves it, signed or not, as a draft.
5. **Save & print referral** (admin account only) needs the referral date, the doctor's
   name and a signature. It saves first, then opens the print window. If nothing opens, allow pop-ups for the Veasna address in
   the browser.

The printout is one A4 page with the Project Battambang butterfly logo and name, the
chosen destinations and referral date ("Referred to Preah Ang Duong Hospital on 16 December
2026"), the patient's details in a compact box of three rows (names and sex; date of birth and
address; the at-risk card, HEF and NSSF answers from registration), "Dear Doctor," and a
one-line opening, the filled-in clinical fields, and, at the foot of the page,
"Yours sincerely" and a short signing space with the chosen doctor's name, the date and the
organisation under it, on the left. The letter is dated the
screening day (the visit's date), which is also the day it says the patient was assessed. A referral saved before doctors could be chosen
leaves the name line blank, to write by hand. Empty fields are left out. To remove the web
address and date that browsers add to the page edges, turn off "Headers and footers"
in the print dialog.

### Uploading a signature

**Upload signature** takes a PNG, JPEG or WebP picture, up to 5 MB, such as a photo or
scan of your signature on white paper. The app checks the file before using it:

- It must really be a picture (checked from the file's contents, not its name), so a
  renamed document is refused. SVG files are not accepted.
- The picture is shrunk to fit the signature box and saved as a small PNG (or JPEG
  for a busy photo). A picture with no visible dark ink, or too much detail to fit,
  is refused with a message saying what to do.
- The backend checks it again and only accepts a small PNG or JPEG.

An uploaded picture can't be drawn over: clear it to draw instead. For the best
result, crop the picture close to the signature.

### Saving your signature for this session

**Save signature**, beside **Clear signature**, keeps the current signature (drawn or
uploaded) for the referrals you write next. Each new referral you create then starts
with it filled in; you can still clear or change it on any one referral. It is kept
only in this browser tab: it is never sent to the backend, and it is forgotten when
you sign out or close the tab. It is only used for the account that saved it. **Stop
using it** forgets it straight away. Saved referrals keep the signature they were
saved with.

**Who signed it:** if someone edits the text but leaves the signature alone, the
original signer and signing time stay. Drawing a new signature records the person
saving it. Clearing the signature and saving removes it. The pop-up shows the account
that is signing; the letter shows the doctor chosen under **Doctor's name**, since a
screening-day account is shared by everyone. This is a handwritten mark on screen, not a
cryptographic digital signature.

## Printing saved referrals

Printing referrals, one or many at once, is for the **admin** and accounts with the
**Print and download** permission; the buttons are not shown to anyone else.

**Print referrals**, at the right of the search row on the Consult page, opens a small
pop-up. **Today** is chosen; pick **A date** to print another screening day's referrals.
It prints every saved referral for patients screened that day. You don't need to select a patient first.

On **Analytics**, press **Print referral letters** on the **Visits with referrals** card.
There you can also choose **A period** (both days included) or **All dates**.

- Referrals are kept in the database, so any day's can be printed later.
- It includes discharged patients and unsigned drafts. Drafts are clearly marked
  **Unsigned draft**.
- It uses the visit date (the screening day), not the referral date (the day at the
  hospital), and prints the oldest first.
- Unsaved changes on screen are not included. Printing never changes any record.
- Each referral starts on a new page. Long text continues onto more pages rather
  than being cut off.
- If there is nothing to print, or loading fails, a message explains why.

## Deleting a referral

In a saved referral, press the red **Delete referral** button, then confirm. This
removes the referral and its signature. The consultation notes and prescription stay.
There is no undo.

## Who can do what

Every account can create, change and sign a referral. Only the admin can print
referrals, one or many at once, or delete one. See
[accounts and permissions](user-roles.md).

## Technical details

- `consultation.doctor_names` (`TEXT[]`, `041_consultation_doctor_names.sql`, added at
  start-up; it renames the `doctor_initials` column of the first version, keeping what was
  saved) keeps every doctor who saved the notes, in the order they first saved.
  `POST /api/visits/consultation/:visit_id` takes an optional `doctor_name` (text, at most
  100 characters; `utils/consultDoctor.js`) and adds it if it isn't there yet. Any name is
  accepted, not only the current list, so a list edited during the day never blocks a save.
  Saves without it (Patient Details, older apps) leave the list as it is. The laptop keeps
  its doctor in `localStorage` under `veasna-consult-doctor`, with the host's date
  (`stores/useConsultDoctorStore.ts`).

- `GET /api/visits/referrals` (the `print` permission) returns referrals for batch
  printing, oldest first, and is never cached: one of `date=YYYY-MM-DD`,
  `from=...&to=...`, `all=true`, or `visit_ids=1,2,...` alone (one Analytics destination's
  patients) (`utils/referralFilter.js`). Without `view_past_visits`, only
  the account's day.
- `DELETE /api/visits/referral/:visit_id` removes the referral and signature and clears
  the consultation's referral flag in one statement. It records who deleted it and
  when. Deleting twice is harmless. It answers `200` with `consultation_updated_at`, the
  consultation's new `last_updated_at` (or `null` without notes); it used to answer `204`.
- `POST /api/visits/referral/:visit_id` takes `expected_updated_at` and refuses a stale
  save with `409`, as the station forms do (`utils/recordVersion.js`).
- Signatures are stored (JSONB) as size-limited pen strokes, or as
  `{ "image": "data:image/png;base64,..." }` for an upload (PNG or JPEG, at most about
  60 KB, checked by `utils/referralSignature.js`), with the signer's ID,
  username and time, all set by the server from the signed-in account. Saving without
  a signature clears earlier signature details. `last_updated_by`/`last_updated_at`
  record every save.
- The print page is a separate HTML page built with escaped text, using only local
  fonts and styles. No online service is used.
- The signature columns are added automatically at server start-up
  (`011_referral_signature.sql`). Older referrals stay unsigned.
- `referral.doctor_name` holds the chosen doctor's name as text (`doctorName` in
  `POST /api/visits/referral/:visit_id`, at most 100 characters; blank saves none). It is
  added at start-up by `023_referral_doctor_destinations.sql`, which also replaces a
  saved Referral destinations list with the new built-in one, once (recorded in
  `applied_data_changes`), so later edits on the Station data page are kept. Saved
  referrals keep the destinations they were saved with.
- The logo is `apps/frontend/public/btb-logo.png`, served by the host, so it prints
  without internet. If it fails to load, the letter prints with the name only.
- Saving or deleting a referral refreshes the consultation data on screen. If
  consultation data fails to load, the buttons are disabled rather than showing an
  empty record that could be overwritten.

Tests (database tests use temporary tables only):

```powershell
npm test --workspace apps/frontend
$env:RUN_DB_TESTS='1'
npm test --workspace apps/backend -- --runInBand tests/referral.database.test.js tests/referralSignature.test.js
```
