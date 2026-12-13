// routes/queue.js
const express = require('express');
const router = express.Router();
const { integerParams, toPositiveInt, isIsoDate } = require('../utils/validation');
// Non-integer IDs in the URL are rejected with 400 before reaching the database.
integerParams(router, ['visitId']);
const db = require('../config/db');
const { authenticateToken, requireRole } = require('../routes/auth');
const { currentVisitDate, getNextQueueNo } = require('../utils/queueNumber');
const { STATIONS } = require('../utils/stations');
const { planStationRoute, setStationNeeded, routeOrderSql } = require('../utils/stationRoute');
const { isTbFlagged, TB_ROUTE_LOCKED_ERROR } = require('../utils/tb');
const { lockFamilies, visitExists, openVisits, finishAtStation, releaseFamily, moveFamilyAlong, tbFamilyHold } = require('../utils/familyMoves');

// GET /api/queue?date=...[&station=...]
// Without station: every visit still in the clinic. With station: only the visits currently
// waiting at that station, in the order they arrived there.
router.get('/', authenticateToken, requireRole(['any']), async (req, res) => {
    // Defaults to the host's clinic day, the same date registration assigns to new visits. A
    // an account without view_past_visits always sees its own day's queue (utils/dayScope.js).
    const date = req.user.visit_scope_date || req.query.date || currentVisitDate();
    const station = req.query.station || null;

    if (!isIsoDate(date)) {
        return res.status(400).json({ error: 'date must be a valid YYYY-MM-DD date' });
    }

    if (station && !STATIONS.includes(station)) {
        return res.status(400).json({ error: `station must be one of: ${STATIONS.join(', ')}` });
    }

    try {
        const queryText = `
            SELECT
                v.id AS visit_id,
                p.id AS patient_id,
                v.queue_no,
                v.sticker_colour,
                p.family,
                p.english_name,
                p.khmer_name,
                p.sex,
                EXTRACT(YEAR FROM AGE(p.date_of_birth)) AS age,
                TO_CHAR(v.created_at, 'HH:MI AM') AS timestamp,
                -- Display the same station-arrival value used by the queue ordering.
                TO_CHAR(COALESCE(cur.entered_at, v.created_at), 'HH:MI AM') AS station_arrival_time,
                cur.station AS current_station,
                -- Here only to go along with the family: the station isn't on their route
                -- (utils/familyMoves.js). They move on with the family.
                cur.with_family,
                -- Done here and waiting for the rest of the family at this station.
                (NOT cur.with_family AND cur.family_ready_at IS NOT NULL) AS family_waiting,
                -- Red flags only observed at registration are not a TB flag.
                NULLIF(tb.status, 'observed') AS tb_status,
                -- Visits before this one (other trips or days): the card then offers Past visits.
                (SELECT COUNT(*)::int FROM visits pv
                  WHERE pv.patient_id = p.id AND pv.id <> v.id
                    AND (pv.visit_date < v.visit_date OR (pv.visit_date = v.visit_date AND pv.created_at < v.created_at))
                ) AS previous_visits,
                -- Suspected TB: shown in red in every queue so doctors can attend to the patient.
                COALESCE(tb.status IN ('suspected', 'tb_likely'), FALSE) AS tb_flagged,
                -- Done at the current station: its form is saved (at Triage, Presenting Complaints and
                -- Medical History; Visual Acuity is optional; at Consult notes and the conditions
                -- addressed, as the form autosaves while the doctor types), or at Pharmacy nothing is
                -- left to dispense. The app then offers to send the patient on.
                CASE WHEN cur.with_family THEN FALSE ELSE CASE cur.station
                    WHEN 'triage' THEN EXISTS (SELECT 1 FROM presenting_complaint x WHERE x.visit_id = v.id)
                        AND EXISTS (SELECT 1 FROM history x WHERE x.visit_id = v.id)
                    WHEN 'consultation' THEN EXISTS (SELECT 1 FROM consultation x WHERE x.visit_id = v.id
                        AND btrim(coalesce(x.notes, '')) <> '' AND x.condition_categories IS NOT NULL)
                    WHEN 'physiotherapy' THEN EXISTS (SELECT 1 FROM physiotherapy x WHERE x.visit_id = v.id)
                    WHEN 'dental' THEN EXISTS (SELECT 1 FROM dental x WHERE x.visit_id = v.id)
                    WHEN 'seva' THEN EXISTS (SELECT 1 FROM seva x WHERE x.visit_id = v.id)
                    WHEN 'pharmacy' THEN NOT EXISTS (SELECT 1 FROM prescriptions x WHERE x.visit_id = v.id AND x.status = 'pending')
                    ELSE FALSE
                END END AS station_done,
                (
                    SELECT COALESCE(json_agg(json_build_object(
                        'station', s.station,
                        'completed', s.completed_at IS NOT NULL
                    ) ORDER BY ${routeOrderSql('s.')}), '[]'::json)
                    FROM visit_stations s
                    WHERE s.visit_id = v.id
                ) AS stations
            FROM visits v
            JOIN patients p ON v.patient_id = p.id
            LEFT JOIN tb_screening tb ON tb.visit_id = v.id
            -- The current station: where the patient goes along with their family, else their first
            -- station not finished.
            LEFT JOIN LATERAL (
                SELECT v.with_family_at AS station, v.with_family_since AS entered_at, NULL::timestamp AS family_ready_at, TRUE AS with_family
                WHERE v.with_family_at IS NOT NULL
                UNION ALL
                (SELECT s.station, s.entered_at, s.family_ready_at, FALSE
                 FROM visit_stations s
                 WHERE v.with_family_at IS NULL AND s.visit_id = v.id AND s.completed_at IS NULL
                 ORDER BY s.position, s.id
                 LIMIT 1)
            ) cur ON TRUE
            WHERE v.visit_date::date = $1::date
              AND v.completed_at IS NULL
              AND ($2::text IS NULL OR cur.station = $2)
            ORDER BY CASE WHEN $2::text IS NULL THEN v.created_at ELSE COALESCE(cur.entered_at, v.created_at) END ASC,
                     v.id ASC;
        `;
        const result = await db.query(queryText, [date, station]);
        res.status(200).json(result.rows);
    } catch (err) {
        console.error('Error fetching queue:', err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// GET /api/queue/next - Preview the next queue number for today
router.get('/next', authenticateToken, requireRole(['any']), async (req, res) => {
    try {
        const queueNo = await getNextQueueNo(db, currentVisitDate());
        res.status(200).json({ queue_no: queueNo });
    } catch (err) {
        console.error('Error fetching next queue number:', err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /api/queue/:visitId/stations/:station/complete - Finish a station and move the visit
// to its next indicated station. Finishing the last station completes the visit.
// In a family, the patient waits until every family member at the station is finished (held: true,
// waiting_for lists who is still being seen); the last one finished takes them all on together, to
// the next station any of them needs (utils/familyMoves.js). Returns { visit_id, completed_station,
// next_station, held, waiting_for, family_moved }. 409 for a patient only going along with their
// family here: they move on with the family.
router.post('/:visitId/stations/:station/complete', authenticateToken, requireRole(['any']), async (req, res) => {
    const visitId = Number(req.params.visitId);
    const { station } = req.params;
    const last_updated_by = req.user.id;

    if (!Number.isInteger(visitId) || visitId < 1) {
        return res.status(400).json({ error: 'Visit ID must be a positive integer' });
    }
    if (!STATIONS.includes(station)) {
        return res.status(400).json({ error: `station must be one of: ${STATIONS.join(', ')}` });
    }

    let client;
    try {
        client = await db.pool.connect();
    } catch (err) {
        console.error('Failed to acquire database connection:', err);
        return res.status(500).json({ error: 'Database connection unavailable' });
    }
    try {
        await client.query('BEGIN');

        if (!await visitExists(client, visitId)) {
            await client.query('ROLLBACK');
            return res.status(404).json({ error: 'Visit not found' });
        }
        // Family moves lock every member, so the family lock comes before this visit's row lock.
        await lockFamilies(client);
        // Lock the visit so two devices cannot advance it at the same time
        const visit = await client.query(
            `SELECT v.id, v.completed_at, p.family, TO_CHAR(v.visit_date, 'YYYY-MM-DD') AS visit_date
             FROM visits v JOIN patients p ON p.id = v.patient_id WHERE v.id = $1 FOR UPDATE OF v`,
            [visitId]
        );
        if (visit.rows.length === 0) {
            await client.query('ROLLBACK');
            return res.status(404).json({ error: 'Visit not found' });
        }

        const [here] = visit.rows[0].completed_at ? [] : await openVisits(client, 'v.id = $1', [visitId]);
        if (!here || here.station !== station) {
            await client.query('ROLLBACK');
            return res.status(409).json({ error: 'Patient is no longer waiting at this station. Refresh the queue.' });
        }
        if (here.with_family) {
            await client.query('ROLLBACK');
            return res.status(409).json({ error: 'This patient is only here with their family. They move on with them.' });
        }

        // In a family, the patient waits for the others here; the last one takes them all on.
        const move = await finishAtStation(client, visitId, station, last_updated_by);
        const body = { visit_id: visitId, completed_station: station, ...move };

        await client.query('COMMIT');
        res.status(200).json(body);
    } catch (err) {
        try { await client.query('ROLLBACK'); } catch (_) {}
        console.error('Error completing station:', err);
        res.status(500).json({ error: 'Internal server error' });
    } finally {
        client.release();
    }
});

// PUT /api/queue/:visitId/stations
// ordered=true treats stations as the explicit remaining route (including repeat stations).
// The UI supplies its original snapshot to reject stale edits from concurrent users.
// A visit flagged for TB only goes to Consultation: its route is refused (409) until the flag is cleared.
router.put('/:visitId/stations', authenticateToken, requireRole(['any']), async (req, res) => {
    const visitId = Number(req.params.visitId);
    const userId = req.user.id;
    if (!Number.isInteger(visitId) || visitId < 1) return res.status(400).json({ error: 'Visit ID must be a positive integer' });
    let client;
    try {
        client = await db.pool.connect();
    } catch (err) {
        console.error('Failed to acquire database connection:', err);
        return res.status(500).json({ error: 'Database connection unavailable' });
    }
    try {
        await client.query('BEGIN');
        await lockFamilies(client);
        // This is the same row lock used by station completion, so routing cannot
        // race with another device moving or discharging the patient.
        const visit = await client.query(
            `SELECT v.id, v.completed_at, p.family, TO_CHAR(v.visit_date, 'YYYY-MM-DD') AS visit_date
             FROM visits v JOIN patients p ON p.id = v.patient_id WHERE v.id = $1 FOR UPDATE OF v`,
            [visitId]
        );
        if (!visit.rows.length || visit.rows[0].completed_at) {
            await client.query('ROLLBACK');
            return res.status(visit.rows.length ? 409 : 404).json({ error: visit.rows.length ? 'Visit is already completed' : 'Visit not found' });
        }
        if (await isTbFlagged(client, visitId)) {
            await client.query('ROLLBACK');
            return res.status(409).json({ error: TB_ROUTE_LOCKED_ERROR });
        }
        const hold = await tbFamilyHold(client, visitId);
        if (hold) {
            await client.query('ROLLBACK');
            return res.status(409).json({ error: hold });
        }
        const existing = await client.query('SELECT * FROM visit_stations WHERE visit_id = $1 ORDER BY position, id', [visitId]);
        const plan = planStationRoute(existing.rows, req.body);
        if (plan.error) {
            await client.query('ROLLBACK');
            return res.status(plan.status).json({ error: plan.error });
        }
        const { previousCurrent, reopened } = plan;
        let { wanted } = plan;
        // A patient going along with their family is at a station not on their route. Their new route
        // is saved; when it has that station, they are seen there from now on. Either way they stay
        // with the family, so no one else moves.
        const { rows: [along] } = await client.query('SELECT with_family_at, with_family_since FROM visits WHERE id = $1', [visitId]);
        const alongAt = along?.with_family_at ? along : null;
        const seenAlong = alongAt && wanted.includes(alongAt.with_family_at);
        if (seenAlong) wanted = [alongAt.with_family_at, ...wanted.filter(station => station !== alongAt.with_family_at)];
        // Save the original completion/arrival timestamps before reopening or removing
        // a station. Clinical forms are deliberately untouched by route edits.
        await client.query(
            'INSERT INTO visit_station_route_history (visit_id, previous_stations, requested_stations, last_updated_by) VALUES ($1, $2::jsonb, $3::jsonb, $4)',
            [visitId, JSON.stringify(existing.rows), JSON.stringify(wanted), userId]
        );
        await client.query(
            'DELETE FROM visit_stations WHERE visit_id = $1 AND completed_at IS NULL AND NOT (station = ANY($2::text[]))',
            [visitId, wanted]
        );
        for (const [index, station] of wanted.entries()) {
            const old = existing.rows.find(row => row.station === station);
            // Keep arrival time only if the patient stays at the same active station.
            // A deferred station gets a new arrival when it becomes current again.
            const stays = !alongAt && index === 0 && station === previousCurrent;
            // Seen at the station they went along to: they arrived there with the family.
            const enteredAt = stays ? old?.entered_at : seenAlong && index === 0 ? alongAt.with_family_since : null;
            // Still going along: none of their own stations has started.
            const starts = index === 0 && (!alongAt || seenAlong);
            // Waiting for family is kept only while the patient stays at the same station.
            await client.query(
                `INSERT INTO visit_stations (visit_id, station, position, entered_at, last_updated_by)
                 VALUES ($1, $2, $3, CASE WHEN $4 THEN COALESCE($5::timestamp, NOW()) ELSE NULL END, $6)
                 ON CONFLICT (visit_id, station) DO UPDATE SET
                    position = EXCLUDED.position, entered_at = EXCLUDED.entered_at, completed_at = NULL,
                    family_ready_at = CASE WHEN $7 THEN visit_stations.family_ready_at END,
                    last_updated_by = EXCLUDED.last_updated_by, last_updated_at = NOW()`,
                [visitId, station, index + 1, starts, enteredAt, userId, stays]
            );
        }
        await client.query(
            `UPDATE visits SET last_updated_by = $2, last_updated_at = NOW(),
                with_family_at = CASE WHEN $3 THEN NULL ELSE with_family_at END,
                with_family_since = CASE WHEN $3 THEN NULL ELSE with_family_since END
             WHERE id = $1`,
            [visitId, userId, !!seenAlong]
        );
        // The family members at the old station are sent along with the patient.
        const familyMoved = !alongAt && previousCurrent && wanted[0] !== previousCurrent
            ? await moveFamilyAlong(client, visitId, { from: previousCurrent, to: wanted[0], leave: wanted.includes(previousCurrent) ? 'keep' : 'drop' }, userId)
            : [];
        // Members of older visits who were waiting for this patient at the old station move on.
        await releaseFamily(client, visit.rows[0], visit.rows[0].family, userId);
        await client.query('COMMIT');
        res.status(200).json({ visit_id: visitId, family_moved: familyMoved, current_station: alongAt && !seenAlong ? alongAt.with_family_at : wanted[0], stations: [...existing.rows.filter(row => row.completed_at && !wanted.includes(row.station)).map(row => row.station), ...wanted], reopened_stations: reopened });
    } catch (err) {
        try { await client.query('ROLLBACK'); } catch (_) {}
        console.error('Error updating visit stations:', err);
        res.status(500).json({ error: 'Unable to update stations' });
    } finally {
        client.release();
    }
});

// PUT /api/queue/:visitId/stations/:station - Body: { needed: boolean }
// Adds one station to the remaining route in clinic order, or removes it: the partner NGO at
// Triage, Physiotherapy at Consultation. Refused (409) while the visit is flagged for TB (its route is fixed), and in
// the cases described at setStationNeeded. Returns { visit_id, stations } (the remaining route).
router.put('/:visitId/stations/:station', authenticateToken, requireRole(['any']), async (req, res) => {
    const visitId = toPositiveInt(req.params.visitId);
    const { station } = req.params;
    const { needed } = req.body;
    if (!visitId) return res.status(400).json({ error: 'Visit ID must be a positive integer' });
    // Pharmacy is added by prescribing, not by hand.
    if (!STATIONS.includes(station) || station === 'pharmacy') {
        return res.status(400).json({ error: `station must be one of: ${STATIONS.filter(s => s !== 'pharmacy').join(', ')}` });
    }
    if (typeof needed !== 'boolean') return res.status(400).json({ error: 'needed must be true or false' });

    let client;
    try {
        client = await db.pool.connect();
    } catch (err) {
        console.error('Failed to acquire database connection:', err);
        return res.status(500).json({ error: 'Database connection unavailable' });
    }
    try {
        await client.query('BEGIN');
        const visit = await client.query('SELECT id FROM visits WHERE id = $1 FOR UPDATE', [visitId]);
        if (!visit.rows.length) {
            await client.query('ROLLBACK');
            return res.status(404).json({ error: 'Visit not found' });
        }
        if (await isTbFlagged(client, visitId)) {
            await client.query('ROLLBACK');
            return res.status(409).json({ error: TB_ROUTE_LOCKED_ERROR });
        }
        const result = await setStationNeeded(client, visitId, station, needed, req.user.id);
        if (result.error) {
            await client.query('ROLLBACK');
            return res.status(result.status).json({ error: result.error });
        }
        await client.query('UPDATE visits SET last_updated_by = $2, last_updated_at = NOW() WHERE id = $1', [visitId, req.user.id]);
        await client.query('COMMIT');
        res.status(200).json({ visit_id: visitId, stations: result.stations });
    } catch (err) {
        try { await client.query('ROLLBACK'); } catch (_) {}
        console.error('Error updating a visit station:', err);
        res.status(500).json({ error: 'Unable to update stations' });
    } finally {
        client.release();
    }
});

// POST /api/queue/:visitId/complete - Discharge: remove the visit from every queue.
// Family members who were waiting only for this patient, or going along with them, move on.
router.post('/:visitId/complete', authenticateToken, requireRole(['any']), async (req, res) => {
    const visitId = Number(req.params.visitId);
    const last_updated_by = req.user && req.user.id;

    if (!Number.isInteger(visitId) || visitId < 1) {
        return res.status(400).json({ error: 'Visit ID must be a positive integer' });
    }

    if (!last_updated_by) {
        return res.status(401).json({ error: 'Authentication required' });
    }

    let client;
    try {
        client = await db.pool.connect();
    } catch (err) {
        console.error('Failed to acquire database connection:', err);
        return res.status(500).json({ error: 'Database connection unavailable' });
    }
    try {
        await client.query('BEGIN');
        await lockFamilies(client);
        const result = await client.query(
            `
            UPDATE visits
            SET completed_at = COALESCE(completed_at, NOW()),
                with_family_at = NULL, with_family_since = NULL,
                last_updated_by = $1,
                last_updated_at = NOW()
            WHERE id = $2
            RETURNING id, completed_at, last_updated_at, last_updated_by,
                TO_CHAR(visit_date, 'YYYY-MM-DD') AS visit_date,
                (SELECT family FROM patients WHERE patients.id = visits.patient_id) AS family
            `,
            [last_updated_by, visitId]
        );

        if (result.rows.length === 0) {
            await client.query('ROLLBACK');
            return res.status(404).json({ error: 'Visit not found' });
        }
        const { family, visit_date, ...visit } = result.rows[0];
        await releaseFamily(client, { visit_date }, family, last_updated_by);
        await client.query('COMMIT');
        res.status(200).json({ visit });
    } catch (err) {
        try { await client.query('ROLLBACK'); } catch (_) {}
        console.error('Error completing queue visit:', err);
        res.status(500).json({ error: 'Internal server error' });
    } finally {
        client.release();
    }
});

// POST /api/queue/:visitId/reopen - Body: { station }
// Brings a finished or discharged visit back into today's screening, waiting at `station`, one of
// the stations on its route (e.g. a patient discharged by mistake). Stations it had finished stay
// finished except `station`, which starts afresh; stations it never reached stay after it. Saved
// forms are kept. Only a visit of the host's clinic day can come back (an earlier day's visit would
// be discharged again by utils/autoDischarge.js), and not while the patient has another open visit
// that day. The old route goes to visit_station_route_history; visits.reopened_at/by record it.
// Family members are not moved. Returns { visit_id, current_station, stations }.
router.post('/:visitId/reopen', authenticateToken, requireRole(['any']), async (req, res) => {
    const visitId = toPositiveInt(req.params.visitId);
    const station = req.body?.station;
    const userId = req.user.id;
    if (!visitId) return res.status(400).json({ error: 'Visit ID must be a positive integer' });
    if (!STATIONS.includes(station)) {
        return res.status(400).json({ error: `station must be one of: ${STATIONS.join(', ')}` });
    }

    let client;
    try {
        client = await db.pool.connect();
    } catch (err) {
        console.error('Failed to acquire database connection:', err);
        return res.status(500).json({ error: 'Database connection unavailable' });
    }
    try {
        await client.query('BEGIN');
        await lockFamilies(client);
        const visit = await client.query(
            `SELECT v.id, v.patient_id, v.completed_at, TO_CHAR(v.visit_date, 'YYYY-MM-DD') AS visit_date
             FROM visits v WHERE v.id = $1 FOR UPDATE`,
            [visitId]
        );
        const refuse = async (status, error) => {
            await client.query('ROLLBACK');
            return res.status(status).json({ error });
        };
        if (!visit.rows.length) return await refuse(404, 'Visit not found');
        const { patient_id: patientId, completed_at: completedAt, visit_date: visitDate } = visit.rows[0];
        if (!completedAt) return await refuse(409, 'This patient is still in screening. Refresh the list.');
        if (visitDate !== currentVisitDate()) {
            return await refuse(409, "Only today's visits can be brought back into screening. Register a new visit instead.");
        }
        const open = await client.query(
            'SELECT 1 FROM visits WHERE patient_id = $1 AND visit_date = $2::date AND completed_at IS NULL AND id <> $3',
            [patientId, visitDate, visitId]
        );
        if (open.rows.length) return await refuse(409, 'This patient already has another visit in screening today.');

        const route = await client.query('SELECT * FROM visit_stations WHERE visit_id = $1 ORDER BY position, id', [visitId]);
        if (!route.rows.some(row => row.station === station)) {
            return await refuse(400, 'Bring the patient back to a station on their route, then use Send to for any other.');
        }
        const wanted = [station, ...route.rows.filter(row => !row.completed_at && row.station !== station).map(row => row.station)];
        await client.query(
            'INSERT INTO visit_station_route_history (visit_id, previous_stations, requested_stations, last_updated_by) VALUES ($1, $2::jsonb, $3::jsonb, $4)',
            [visitId, JSON.stringify(route.rows), JSON.stringify(wanted), userId]
        );
        // The chosen station starts now; stations never reached wait after it, in their order.
        for (const [index, name] of wanted.entries()) {
            await client.query(
                `UPDATE visit_stations SET position = $3, completed_at = NULL, family_ready_at = NULL,
                    entered_at = CASE WHEN $4 THEN NOW() ELSE NULL END, last_updated_by = $5, last_updated_at = NOW()
                 WHERE visit_id = $1 AND station = $2`,
                [visitId, name, index + 1, index === 0, userId]
            );
        }
        await client.query(
            `UPDATE visits SET completed_at = NULL, auto_discharged = FALSE, reopened_at = NOW(), reopened_by = $2,
                with_family_at = NULL, with_family_since = NULL,
                last_updated_by = $2, last_updated_at = NOW()
             WHERE id = $1`,
            [visitId, userId]
        );
        await client.query('COMMIT');
        const finished = route.rows.filter(row => row.completed_at && row.station !== station).map(row => row.station);
        res.status(200).json({ visit_id: visitId, current_station: station, stations: [...finished, ...wanted] });
    } catch (err) {
        try { await client.query('ROLLBACK'); } catch (_) {}
        console.error('Error reopening visit:', err);
        res.status(500).json({ error: 'Unable to bring the patient back into screening' });
    } finally {
        client.release();
    }
});

module.exports = router;
