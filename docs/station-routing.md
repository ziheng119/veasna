# Stations, returning to and skipping them

## Stations and their order

Patients go through the stations they need in this order:

| Station | Who sends the patient there |
| --- | --- |
| Triage | Every patient, at registration (except suspected TB, below) |
| Dental | Ticked under **Next stations** at the end of Triage |
| Consult | Ticked under **Next stations** at the end of Triage |
| Physiotherapy | Only the doctor, with **Refer to physiotherapy station** on the Consult page |
| Partner NGO | Ticked under **Next stations** at the end of Triage, or by ticking **Suspected eye problems** on Visual Acuity (Triage asks about the eyes; Partner NGO takes the readings). Unticking it takes Partner NGO off again, unless it was already on the route |
| Pharmacy | Only when the doctor prescribes something at Consult |

- **Registration doesn't choose stations.** Every patient is queued at Triage only. Under the
  registration details (height, weight and so on) at the top of the Triage form, Triage ticks the patient's **Next stations** (Dental, Consult, Partner
  NGO); none is ticked to start with. The ticked stations are added to the route, in clinic
  order, when the patient is sent on (**Save & next**, **Send to next station** or **Next** on
  the queue card); unticking one already on the route takes it off. A station the patient has
  already finished shows as done. Sending a patient on with nothing ticked (and no other
  station left) asks first, since it finishes their visit.
- **Dental** comes before Consult so the doctor already has the dental notes and can
  refer the patient on. It shows the patient's triage notes, where tooth problems found at Triage are
  written. The students note what they did and tick **Referral needed** if the patient
  should go to hospital. The doctor sees both on the Consult page, under **Dental notes**:
  a ticked **Referral required from Dental** box (it can only be changed at Dental) and the
  students' notes. The doctor makes the referral from there with **Create referral**.
- **Physiotherapy** has limited places, so a patient only joins its queue after the doctor
  ticks **Refer to physiotherapy station**. It isn't offered at registration or in
  **Send to**. Unticking it takes the patient off the Physiotherapy queue again.
- **Pharmacy** has its own queue on the Pharmacy page. Nobody is on it until a doctor
  prescribes: the first prescription adds Pharmacy to the patient's stations, after the
  others, and the patient appears in the Pharmacy queue when they get there. If the
  patient has already been to Pharmacy (for example, sent back to Consult) a new
  prescription puts Pharmacy back on their route. A prescription for a visit that is
  already finished stays on the Pharmacy page's pending list. Picking a
  patient shows only their prescriptions; once they are dispensed, press **Discharge** to
  complete the visit. A patient with no prescription finishes at their last station: there **Finish** is greyed out, and **Discharge** unlocks once the station is done. If
  every prescription is cancelled before the patient reaches Pharmacy, Pharmacy comes off
  their stations again.
- A station added later (Physiotherapy, Partner NGO, Pharmacy) goes in its place in this
  order, never ahead of the station the patient is waiting at, and keeps any custom order
  made with **Send to**.

## Finishing at a station

A patient is **done** at a station once everything needed there is saved:

| Station | Done when |
| --- | --- |
| Triage | Presenting Complaints and Medical History are saved (Visual Acuity is optional) |
| Dental, Physiotherapy, Partner NGO | The station's notes are saved |
| Consult | Notes are saved with the conditions addressed ticked (or None). The notes autosave as the doctor types, so a saved record alone isn't done |
| Pharmacy | Nothing is left to dispense (every prescription dispensed or cancelled) |

- Their card in the station queue then shows a green **Done here**, and the form shows
  **Done at [station]** with a **Send to next station** button.
- **Save & next**, beside each form's Save, does it in one go: it saves the form, sends
  the patient to their next station (or finishes their visit after the last one), and
  opens the next patient waiting in this queue, in the order shown.
- **Save & next** turns green with a tick once everything needed at the station is filled
  in (or already saved), so you can see the patient is ready to move on. Until then,
  hovering over it says what is still missing:

  | Station | Green when |
  | --- | --- |
  | Triage | The fields marked * on Presenting Complaints and Medical History are filled in or saved (Visual Acuity is optional) |
  | Dental | What was done is written |
  | Consult | Notes are written and the conditions addressed are ticked (or **None of the listed conditions**) |
  | Physiotherapy | Notes are written or the body chart is marked |
  | Partner NGO | All four eye readings (with glasses optional) are taken and a diagnosis is written |

  It still saves a part-filled form if you press it while grey.
- At Triage, **Save & next** on any section saves that section and any other section
  with something typed in, then names any section still empty instead of moving the
  patient on.
- At Consult, prescribe and tick **Refer to physiotherapy station** before **Save & next**,
  so the patient goes to the right place. Consult has no separate Save: the notes autosave,
  **Save & next** is the one finish, and the what-is-missing line is written beside it
  rather than only on hover. **Save & next** turns green only once the notes and conditions
  are saved: it goes back to blue while a change is waiting to save. It shows no **Done at
  Consult** prompt above the form.
- A form that is already saved can be saved again by anyone, for example when the doctor
  finds more later. **Save & next** then saves the changes and sends the patient on.
- **Next** on the patient's queue card (and **Send to next station**) also saves first:
  whatever has been typed into the open patient's form since it was opened or last saved
  is saved, then the patient is sent on. At Triage each section with changes is saved.
  A form nobody has typed into is not saved, so no empty record is made. If the save
  fails (for example an eye reading that isn't a Snellen value), the patient stays and
  the message says why. **Past visits** on the card saves the same way before opening
  the patient's earlier visits.
- **Moved on from another device.** If the patient open on one device is sent on,
  finished or discharged on another, the first device notices when its queue updates.
  Anything typed for them there is saved, their forms close, and the empty panel says
  where they went, e.g. "Queue 12, Sok Dara, was sent to Pharmacy from another device".
  If that save fails, the forms stay open with the reason and a **Close patient**
  button, so nothing typed is lost. Moves made on the device itself (Next, Send to,
  Discharge, a TB flag) never show this. (`patientLeft` in
  `components/shared/StationFlow.tsx`, detected by `QueuePatientPicker.tsx`.)

### Families move together

Members of a family (see [queue numbers and families](queue-ordering.md#queue-numbers-and-families))
stay together. They go to every station as one group, even a station only one of them needs.

**They wait for each other at each station.**

- Finish each member as usual (**Next**, **Save & next** or **Send to next station**). A
  member finished while others are still being seen there shows **Waiting for family** and
  stays in the queue. Their forms can still be opened and changed.
- Finishing the last member at the station takes the whole family on together.

**They follow whoever needs a station.**

- The family goes to the next station any of them needs, the earliest in clinic order
  (Triage, Dental, Consult, Physiotherapy, Partner NGO, Pharmacy).
- Members whose own next station it is are seen there. The others go along: their card shows
  **Accompanying family member**, the station isn't added to their route, and their own next
  station waits. Their **Next** is greyed out, and the station's forms aren't shown for them.
- **Example:** Dad needs Dental, then Consult; Mum and Son need only Consult. After Triage all
  three go to Dental. Mum and Son are marked as only going along. When Dad is finished at
  Dental, all three go to Consult.
- A member is seen only at their own next station, so **Skip for now** still holds: a member
  who skipped Dental goes along there with the family and is seen at Dental later.
- A member with no stations left stays with the family, e.g. at Pharmacy while another member
  collects medicine. Their visits finish together when the family leaves its last station.
- To see someone who is only going along, press **Send to** on their card and add the station
  the family is at. They are then seen there, and the family waits for them too. Any other
  change to their route is saved, and they stay with the family.

**Moving a family, or one member, by hand:**

- **Send to** on a member sends the family at that station to the same station. Members who
  have it still to do are seen there; the others go along. The station they leave is kept for
  later or taken off, as it was for the patient.
- **Discharge** a member, take them out of the family, or delete them, and whoever was waiting
  for them (or going along with them) moves on. A member taken out of the family while going
  along goes on to their own next station.

**Suspected TB:**

- Flagging a member sends them to Consult and takes every family member in that day's queue
  straight to Consult with them. Members with Consult still to do are seen there; the others go
  along. Their unfinished stations are kept for after Consult.
- While the flagged member waits at Consult, the family there waits for them, and **Send to**
  can't take the others away from Consult (the app says who they are waiting for).
- A flagged member follows their own route only (Consult, then Pharmacy if prescribed) and never
  goes along elsewhere. Once the doctor clears the flag, they go with the family again.

**Good to know:**

- A family member at another station, or one not in the clinic that day, isn't moved.
- Any account that may edit today's queue can group families, on Registration and in each
  station queue.

While a patient is in the clinic, anyone signed in (user or admin) can send them to
the next station, change which stations they still go to and in what order, or
discharge them. (To change how a queue is sorted, see
[queue ordering](queue-ordering.md).)

## How to use it

Press **Send to** on a patient in a station queue:

- **Return to [station]** reopens a station the patient has finished and makes it next.
- **Skip for now** moves a station to the end of the route. It isn't marked as done.
- Drag a station by its grip (⋮⋮) to reorder the remaining stations. The others slide
  aside to show where it will land. With a keyboard, focus the grip and press the up or
  down arrow.
- **Add [station]** adds a station; **Remove** takes it off the remaining route, after
  you confirm in a pop-up. Physiotherapy and Pharmacy can't be added here (only from the
  Consult page, see above), but they can be moved, removed, or returned to once finished.
- **Save** applies the new route and sends the patient to its first station.
  **Cancel** changes nothing.

**Example:** a patient is due at Partner NGO, then Consultation. Choosing **Skip for now** on
Partner NGO sends them to Consultation first. When Consultation is finished, they go back to
Partner NGO. You could also add Triage at the front for a repeat check.

Good to know:

- Forms and notes already saved at a station are kept when the patient returns to it.
- Finishing the last station still completes the visit.
- A finished or discharged patient isn't in any station queue, so **Send to** can't reach them.
  Bring them back from the Patient List (see below).
- Suspected TB is not a stop. It is a flag on the visit that sends the patient to
  Consultation only, and their route can't be changed until the flag is cleared (see below).
- If someone else changed the route while you had the dialog open, saving shows a
  conflict message. Close the dialog and open it again to see the current route.

## Bringing a finished patient back

A patient who finished their last station or was discharged today (for example by mistake)
shows **Finished** in the Patient List's **Current Station** column. To bring them back:

1. Press their row (anywhere but the action buttons), or **Finished** on it.
2. Pick the station they go back to. The list shows the stations on their route, in order, with
   the one where they left already picked: the station they were waiting at when they were
   discharged, or the last one they finished.
3. Press **Bring back to [station]**. They join that station's queue as a new arrival, and the
   app opens them there.

Good to know:

- Forms and notes already saved are kept. Stations they finished after the one picked stay
  finished. Stations they never reached (if they were discharged early) are still to go, after it.
- Only today's visits can come back. A patient from an earlier day needs a new visit.
- Their family isn't moved. Family members still waiting at that station wait for them as usual.
- It needs the **Edit today's queue** permission. Without it, **Finished** shows but can't be pressed.
- The visit keeps a record that it was brought back (`visits.reopened_at` and `reopened_by`, also
  in the patient export), and the route before is saved in `visit_station_route_history`.

## Suspected TB patients

A patient with TB red flags is kept apart in the TB tent, and a doctor goes to see them
there. Veasna follows that:

1. **Flag:** tick **3 or more** TB red flags at registration, or press **Flag suspected
   TB** at Triage and tick 3 or more. With fewer, the patient isn't flagged and goes
   through their stations as usual; the form shows how many are ticked. Red flags ticked at
   registration are still saved, with any TB notes, as noted symptoms: Triage sees them, ticked
   already when it opens **Flag suspected TB**, and they show on Patient Details.
2. **Consult only:** a flagged patient goes **straight to the Consult queue**, shown in
   red with a **TB** label in every queue. Consult is their only station: any others
   (Triage, Dental, Partner NGO) are taken off their route, they skip Triage, and the doctor can't send them to Physiotherapy. If the doctor prescribes,
   Pharmacy is added after Consult as for any patient.
3. **Clear:** the doctor who sees them in the TB tent presses **Clear TB** on the
   patient's card in the **Consult** queue and confirms in the pop-up. The red marker
   goes; the patient stays in the Consult queue. Clear TB isn't offered on Registration, at
   Triage or in other queues.
4. **Next:** the doctor writes the consultation notes, prescribes, and presses **Next**.
   The patient moves to the Pharmacy queue for their prescriptions (or, with nothing
   prescribed, **Discharge** ends their visit once the notes are saved).

While a patient is flagged for TB their stations can't be changed, so **Send to** is greyed
out on their card. **Next** and **Discharge** still work. Once the flag is cleared, **Send to**
works again: for a patient flagged by mistake, the doctor clears TB at Consult and adds back
the stations they still need (Dental, Physiotherapy, Partner NGO).

Good to know:

- The flag can only be cleared while the patient is waiting at Consult; the server
  refuses it anywhere else, for admins too. The flag of a finished or discharged visit
  can be corrected on **Patient Details**. Clearing also removes any other stations
  left on an older visit's route.
- Flagging a patient whose Consultation is already finished doesn't reopen it.
- If two people clear the same patient, the second press changes nothing.
- Anyone can change the red flags or notes of an existing flag (on **Patient Details**).
  That never moves the patient.
- A patient flagged by mistake still goes to Consult only. The doctor can **Discharge**
  them; register a new visit if they need other stations.

## Technical details

Families: `apps/backend/utils/familyMoves.js`. A member finished while others at the station are
still being seen gets `visit_stations.family_ready_at`; the last one finished moves the group on
(`finishAtStation`, `moveGroupOn`). A member only going along has `visits.with_family_at` (the
station) and `with_family_since` (migration `038_with_family.sql`): while set, that is the visit's
current station everywhere (`currentStationSql` in `apps/backend/utils/stations.js`), and the
visit's own stations in `visit_stations` are left as they were. So `visit_stations` remains a
record of stations the patient was actually seen at.

`visit_stations.position` holds each visit's own route. Finishing a station moves the
patient to the next unfinished station by position. Flagging or clearing TB makes
Consultation the only unfinished station (`TB_ROUTE` and `sendToConsultation` in
`apps/backend/utils/tb.js`), recorded in `visit_station_route_history` like any route
change. `PUT /api/queue/:visitId/stations` returns HTTP 409 for any visit with a TB
record (flagged or cleared), for admins too.

`PUT /api/queue/:visitId/stations` takes the new route and the route the dialog
started from:

```json
{
  "stations": ["consultation", "seva"],
  "ordered": true,
  "expected_stations": [
    { "station": "triage", "completed": true },
    { "station": "seva", "completed": false },
    { "station": "consultation", "completed": false }
  ]
}
```

- The visit is locked during the change. If its route no longer matches
  `expected_stations`, the server returns HTTP 409.
- Requests without `ordered` (older clients) keep finished stations and the existing
  order, and add new stations at the end, with TB still first.
- Adding Physiotherapy or Pharmacy to a route that doesn't have them returns HTTP 400
  (`DOCTOR_ADDED_STATIONS` in `apps/backend/utils/stations.js`). They are added with
  `PUT /api/queue/:visitId/stations/physiotherapy` (the Consult checkbox) and by
  `POST /api/prescriptions`; cancelling a visit's last prescription
  (`POST /api/prescriptions/:id/cancel`) removes Pharmacy unless the patient is already
  waiting there.
- Before each change, `visit_station_route_history` records the old route, the new
  route, who changed it and when. If that record can't be saved, the change is undone.
- The current station keeps its arrival time if it stays current. A station gets a new
  arrival time when the patient moves to it.
- Other devices refresh through the usual live updates.

The history table is created automatically when the server starts (migration
`010_station_route_history.sql`). If start-up logs a migration warning, fix it before
editing routes.

```bash
npm test --workspace apps/backend -- --runInBand tests/stationRoute.test.js tests/realtime.test.js tests/tbRegistration.test.js
npm test --workspace apps/frontend
```

Database checks, using temporary tables only (PowerShell):

```powershell
$env:RUN_DB_TESTS='1'
npm test --workspace apps/backend -- --runInBand tests/stationRoute.database.test.js tests/tbFlow.database.test.js tests/prescriptions.database.test.js
Remove-Item Env:RUN_DB_TESTS
```

Manual check with two signed-in devices: skip a station on one, and confirm the other
shows the new next station. Finish that station and confirm the skipped one comes back.
Also try reopening a finished station, and saving from a dialog that is out of date.
