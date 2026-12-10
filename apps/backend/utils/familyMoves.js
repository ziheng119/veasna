// utils/familyMoves.js
// A family (patients.family) moves between stations together. See docs/station-routing.md.
//
// - Waiting: a member finished at a station (Next, Save & next) is marked ready there
//   (visit_stations.family_ready_at) and waits until every family member at that station is ready.
//   The last one finished takes them all on together (finishAtStation, moveGroupOn).
// - Going along: the family then goes to the next station any of them needs, the earliest in clinic
//   order (STATIONS). Members whose own next station it is are seen there. The others go along
//   without it being added to their route (visits.with_family_at): they are ready there straight
//   away, and their own next station waits until the family moves on.
// - Send to and a TB flag take the family along to the same station (moveFamilyAlong).
// - A member flagged for TB keeps their fixed route (Consult, then Pharmacy if prescribed) and never
//   goes along elsewhere. A visit cleared of TB keeps its route too, but can go along.
// - Discharging, removing or deleting a member, or a TB flag sending them away, lets whoever was
//   waiting for them move on (releaseFamily, releasePatient, releaseVisitFamily).
const { STATIONS } = require('./stations');
const { isTbVisit, TB_FLAGGED_STATUSES } = require('./tb');

const FAMILY_LOCK_NAMESPACE = 7102;

// Serializes family changes and station moves until the transaction ends. Take it before any visit
// or patient row lock, so moving a family (which locks every member) can't deadlock.
function lockFamilies(client) {
  return client.query('SELECT pg_advisory_xact_lock($1, 0)', [FAMILY_LOCK_NAMESPACE]);
}

// Whether the visit exists, read before taking any lock.
async function visitExists(client, visitId) {
  const { rows } = await client.query('SELECT 1 FROM visits WHERE id = $1', [visitId]);
  return rows.length > 0;
}

// Open visits with where they are now: { visit_id, queue_no, english_name, family, visit_date,
// station, with_family, ready, tb_flagged }. station is where they go along with the family, else
// their first station not finished (null for an open visit with neither). ready: finished here and
// waiting for the family, or only going along. `where` filters visits v / patients p with params.
async function openVisits(client, where, params) {
  const { rows } = await client.query(
    `SELECT v.id AS visit_id, v.queue_no, p.english_name, p.family, TO_CHAR(v.visit_date, 'YYYY-MM-DD') AS visit_date,
            COALESCE(v.with_family_at, cur.station) AS station,
            v.with_family_at IS NOT NULL AS with_family,
            (v.with_family_at IS NOT NULL OR cur.family_ready_at IS NOT NULL) AS ready,
            EXISTS (SELECT 1 FROM tb_screening tb WHERE tb.visit_id = v.id AND tb.status = ANY($${params.length + 1}::text[])) AS tb_flagged
     FROM visits v
     JOIN patients p ON p.id = v.patient_id
     LEFT JOIN LATERAL (
         SELECT s.station, s.family_ready_at FROM visit_stations s
         WHERE s.visit_id = v.id AND s.completed_at IS NULL ORDER BY s.position, s.id LIMIT 1
     ) cur ON TRUE
     WHERE v.completed_at IS NULL AND ${where}
     ORDER BY v.id`,
    [...params, TB_FLAGGED_STATUSES]
  );
  return rows;
}

// The family's open visits on a day, locked, with where they are now (openVisits). The caller holds
// lockFamilies.
async function familyMembers(client, place, family) {
  const params = [place.visit_date, family];
  const where = 'v.visit_date = $1::date AND p.family = $2';
  await client.query(
    `SELECT v.id FROM visits v JOIN patients p ON p.id = v.patient_id WHERE v.completed_at IS NULL AND ${where} ORDER BY v.id FOR UPDATE OF v`,
    params
  );
  return (await openVisits(client, where, params)).filter((member) => member.station);
}

// The visit's day and family.
async function visitPlace(client, visitId) {
  const { rows } = await client.query(
    `SELECT TO_CHAR(v.visit_date, 'YYYY-MM-DD') AS visit_date, p.family
     FROM visits v JOIN patients p ON p.id = v.patient_id WHERE v.id = $1`,
    [visitId]
  );
  return rows[0] ?? null;
}

async function pendingRoute(client, visitId) {
  const { rows } = await client.query(
    'SELECT * FROM visit_stations WHERE visit_id = $1 AND completed_at IS NULL ORDER BY position, id',
    [visitId]
  );
  return rows;
}

async function touchVisit(client, visitId, userId) {
  await client.query('UPDATE visits SET last_updated_by = $2, last_updated_at = NOW() WHERE id = $1', [visitId, userId]);
}

// The visit goes along with its family to `station`, which is not on its route.
async function goAlong(client, visitId, station, userId) {
  await client.query(
    `UPDATE visits SET with_family_at = $2, with_family_since = NOW(), last_updated_by = $3, last_updated_at = NOW()
     WHERE id = $1`,
    [visitId, station, userId]
  );
}

async function stopGoingAlong(client, visitId, userId) {
  await client.query(
    `UPDATE visits SET with_family_at = NULL, with_family_since = NULL, last_updated_by = $2, last_updated_at = NOW()
     WHERE id = $1 AND with_family_at IS NOT NULL`,
    [visitId, userId]
  );
}

// The visit is seen at `station` (on its route) from now.
async function startStation(client, visitId, station, userId) {
  await client.query(
    `UPDATE visit_stations SET entered_at = NOW(), family_ready_at = NULL, last_updated_by = $3, last_updated_at = NOW()
     WHERE visit_id = $1 AND station = $2 AND completed_at IS NULL`,
    [visitId, station, userId]
  );
}

async function completeVisit(client, visitId, userId) {
  await client.query(
    `UPDATE visits SET completed_at = NOW(), with_family_at = NULL, with_family_since = NULL,
        last_updated_by = $2, last_updated_at = NOW()
     WHERE id = $1`,
    [visitId, userId]
  );
}

// Moves a group (open visits at `station`, as from openVisits, all ready) on together. Members seen
// there finish it; members going along stop. The group then goes to the next station any of them
// needs, the earliest in clinic order: members whose own next station it is are seen there, the
// others go along. A member flagged for TB follows their own route. When none has a station left,
// every visit is complete. Returns [{ visit_id, queue_no, completed_station, next_station }].
async function moveGroupOn(client, group, station, userId) {
  const plans = [];
  for (const member of group) {
    if (member.with_family) {
      await stopGoingAlong(client, member.visit_id, userId);
    } else {
      await client.query(
        `UPDATE visit_stations SET completed_at = NOW(), family_ready_at = NULL, last_updated_by = $3, last_updated_at = NOW()
         WHERE visit_id = $1 AND station = $2 AND completed_at IS NULL`,
        [member.visit_id, station, userId]
      );
    }
    const [next] = await pendingRoute(client, member.visit_id);
    plans.push({ member, next: next?.station ?? null });
  }
  const needed = new Set(plans.filter(({ member, next }) => next && !member.tb_flagged).map(({ next }) => next));
  const stop = STATIONS.find((name) => needed.has(name)) ?? null;
  const moved = [];
  for (const { member, next } of plans) {
    let now = next;
    if (member.tb_flagged || next === stop) {
      if (next) await startStation(client, member.visit_id, next, userId);
      else await completeVisit(client, member.visit_id, userId);
    } else {
      await goAlong(client, member.visit_id, stop, userId);
      now = stop;
    }
    await touchVisit(client, member.visit_id, userId);
    moved.push({ visit_id: member.visit_id, queue_no: member.queue_no, completed_station: station, next_station: now });
  }
  return moved;
}

// Finishes the visit at `station`, where it waits and is seen (the caller checked). Alone, or when
// every family member at the station is ready, the group moves on now (moveGroupOn). Otherwise it
// waits for them. The caller holds lockFamilies. Returns { held, waiting_for: [{ visit_id, queue_no,
// english_name }], next_station, family_moved: [{ visit_id, queue_no, completed_station, next_station }] }.
async function finishAtStation(client, visitId, station, userId) {
  await client.query(
    `UPDATE visit_stations SET family_ready_at = COALESCE(family_ready_at, NOW()), last_updated_by = $3, last_updated_at = NOW()
     WHERE visit_id = $1 AND station = $2 AND completed_at IS NULL`,
    [visitId, station, userId]
  );
  const place = await visitPlace(client, visitId);
  let here = place?.family
    ? (await familyMembers(client, place, place.family)).filter((member) => member.station === station)
    : [];
  if (!here.some((member) => member.visit_id === visitId)) here = await openVisits(client, 'v.id = $1', [visitId]);
  const waiting = here.filter((member) => !member.ready);
  if (waiting.length) {
    return {
      held: true,
      waiting_for: waiting.map(({ visit_id, queue_no, english_name }) => ({ visit_id, queue_no, english_name })),
      next_station: null,
      family_moved: [],
    };
  }
  const moved = await moveGroupOn(client, here, station, userId);
  return {
    held: false,
    waiting_for: [],
    next_station: moved.find((member) => member.visit_id === visitId)?.next_station ?? null,
    family_moved: moved.filter((member) => member.visit_id !== visitId),
  };
}

// Moves on every group of family members who are all ready at the station they are at, e.g. after
// the member they waited for was discharged. place gives the day ({ visit_date }). Returns
// { moved: [{ visit_id, queue_no, completed_station, next_station }], members } where members are the
// family's open visits there before the move.
async function releaseFamily(client, place, family, userId) {
  if (!family) return { moved: [], members: [] };
  const members = await familyMembers(client, place, family);
  const moved = [];
  for (const station of new Set(members.map((member) => member.station))) {
    const here = members.filter((member) => member.station === station);
    if (here.every((member) => member.ready)) moved.push(...await moveGroupOn(client, here, station, userId));
  }
  return { moved, members };
}

// After a patient's family changed (joined, left, or the family was dissolved), lets their open
// visits move on if no one is left to wait for or go along with: with the family's other members, or
// alone.
async function releasePatient(client, patientId, userId) {
  const { rows } = await client.query(
    `SELECT v.id, TO_CHAR(v.visit_date, 'YYYY-MM-DD') AS visit_date, p.family
     FROM visits v JOIN patients p ON p.id = v.patient_id
     WHERE v.patient_id = $1 AND v.completed_at IS NULL`,
    [patientId]
  );
  for (const visit of rows) {
    if (visit.family) await releaseFamily(client, visit, visit.family, userId);
    const [me] = await openVisits(client, 'v.id = $1', [visit.id]);
    if (!me?.station) continue;
    // Going along, but none of their family is seen at that station: they follow their own route.
    // Waiting for family, but not in one: they move on alone.
    const family = visit.family ? await familyMembers(client, visit, visit.family) : [];
    const seenThere = family.some((member) => member.visit_id !== visit.id && member.station === me.station && !member.with_family);
    if ((me.with_family && !seenThere) || (!visit.family && me.ready)) await moveGroupOn(client, [me], me.station, userId);
  }
}

// After a visit left the station its family is at (e.g. a TB flag sent it to Consultation), lets the
// members waiting there move on. The caller holds lockFamilies.
async function releaseVisitFamily(client, visitId, userId) {
  const place = await visitPlace(client, visitId);
  if (place) await releaseFamily(client, place, place.family, userId);
}

// Rewrites the pending route in the order given, recording the old one. `to` (first) starts now.
async function reorderRoute(client, visitId, route, wanted, userId) {
  await client.query(
    'INSERT INTO visit_station_route_history (visit_id, previous_stations, requested_stations, last_updated_by) VALUES ($1, $2::jsonb, $3::jsonb, $4)',
    [visitId, JSON.stringify(route), JSON.stringify(wanted), userId]
  );
  for (const [index, station] of wanted.entries()) {
    await client.query(
      `UPDATE visit_stations SET position = $3, entered_at = CASE WHEN $4 THEN NOW() END, family_ready_at = NULL,
          last_updated_by = $5, last_updated_at = NOW()
       WHERE visit_id = $1 AND station = $2 AND completed_at IS NULL`,
      [visitId, station, index + 1, index === 0, userId]
    );
  }
}

// Sends the visit's family members along with it, so the family stays together: every member open
// that day at station `from` (at any station when from is null) goes to `to` as well. A member who
// has `to` still to do is seen there: it moves to the front of their route, and their station `from`
// is kept for after it ('keep') or taken off their route ('drop'), as the patient's was. A member
// without it goes along (it isn't added to their route); their station `from` is kept or taken off
// the same way. A visit flagged for TB is left alone; one cleared of TB keeps its route and goes
// along. The caller holds lockFamilies. Returns [{ visit_id, queue_no, next_station }].
async function moveFamilyAlong(client, visitId, { from, to, leave }, userId) {
  const place = await visitPlace(client, visitId);
  if (!place?.family) return [];
  const members = (await familyMembers(client, place, place.family))
    .filter((member) => member.visit_id !== visitId && (from === null || member.station === from) && member.station !== to);
  const moved = [];
  for (const member of members) {
    if (member.tb_flagged) continue;
    const fixedRoute = await isTbVisit(client, member.visit_id);
    const { rows: route } = await client.query('SELECT * FROM visit_stations WHERE visit_id = $1 ORDER BY position, id', [member.visit_id]);
    const pending = route.filter((row) => !row.completed_at).map((row) => row.station);
    // The station they leave: where they were seen (not one they only went along to).
    const left = member.with_family ? null : pending[0];
    if (left && leave === 'drop' && !fixedRoute) {
      await client.query(
        'INSERT INTO visit_station_route_history (visit_id, previous_stations, requested_stations, last_updated_by) VALUES ($1, $2::jsonb, $3::jsonb, $4)',
        [member.visit_id, JSON.stringify(route), JSON.stringify(pending.slice(1)), userId]
      );
      await client.query('DELETE FROM visit_stations WHERE visit_id = $1 AND station = $2 AND completed_at IS NULL', [member.visit_id, left]);
      pending.shift();
    }
    if (!fixedRoute && pending.includes(to)) {
      const rest = pending.filter((station) => station !== to);
      await stopGoingAlong(client, member.visit_id, userId);
      await reorderRoute(client, member.visit_id, route, [to, ...rest], userId);
    } else {
      // Their own next station waits, as it was, until the family moves on.
      await client.query(
        `UPDATE visit_stations SET entered_at = NULL, family_ready_at = NULL, last_updated_by = $2, last_updated_at = NOW()
         WHERE visit_id = $1 AND completed_at IS NULL`,
        [member.visit_id, userId]
      );
      await goAlong(client, member.visit_id, to, userId);
    }
    await touchVisit(client, member.visit_id, userId);
    moved.push({ visit_id: member.visit_id, queue_no: member.queue_no, next_station: to });
  }
  return moved;
}

// While a family member flagged for TB waits at Consult, the rest of the family there can't be sent
// elsewhere with Send to: they stay at Consult together until the doctor has seen the flagged member.
// (Finishing them is fine: they wait for the flagged member like any family member.) Returns the
// refusal message for the visit, or null. The caller holds lockFamilies.
async function tbFamilyHold(client, visitId) {
  const place = await visitPlace(client, visitId);
  if (!place?.family) return null;
  const members = await familyMembers(client, place, place.family);
  if (members.find((member) => member.visit_id === visitId)?.station !== 'consultation') return null;
  const flagged = members.filter((member) => member.visit_id !== visitId && member.tb_flagged && member.station === 'consultation' && !member.ready);
  if (!flagged.length) return null;
  const names = flagged.map((member) => `${member.queue_no}${member.english_name ? ` ${member.english_name}` : ''}`).join(', ');
  return `Family member ${names} is flagged for suspected TB. The family stays at Consult together until the doctor has seen them.`;
}

module.exports = {
  lockFamilies, visitExists, openVisits, finishAtStation, moveGroupOn, releaseFamily, releasePatient,
  releaseVisitFamily, moveFamilyAlong, tbFamilyHold, stopGoingAlong, startStation,
};
