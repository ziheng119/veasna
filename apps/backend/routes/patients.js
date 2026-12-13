// routes/patients.js

const express = require('express');
const router = express.Router();
const { integerParams, isIsoDate } = require('../utils/validation');
// Non-integer IDs in the URL are rejected with 400 before reaching the database.
integerParams(router, ['id']);
const db = require('../config/db');
const { authenticateToken, requireRole } = require('../routes/auth');
const { currentVisitDate } = require('../utils/queueNumber');
const { patientOnDaySql } = require('../utils/dayScope');
const { currentStationSql } = require('../utils/stations');
const { routeOrderSql } = require('../utils/stationRoute');

// The Patient List: every patient (an account without view_past: those queued on its day).
router.get('/', authenticateToken, requireRole(['any']), async (req, res) => {
  const { visit_date } = req.query;

  if (visit_date && !isIsoDate(visit_date)) {
    return res.status(400).json({ error: 'visit_date must be a valid YYYY-MM-DD date' });
  }

  try {
    // $1: today's clinic date, for where the patient is waiting now. $2: the day an account without
    // view_past is limited to (only patients queued that day), else NULL.
    const values = [currentVisitDate(), req.user.scope_date ?? null];
    let visitFilter = '';

    if (visit_date) {
      values.push(visit_date);
      visitFilter = `
        AND EXISTS (
          SELECT 1
          FROM visits v
          WHERE v.patient_id = p.id
            AND v.visit_date = $3::date
        )
      `;
    }

    const queryText = `
      SELECT p.*,
        -- Most recent day the patient was seen at a screening (YYYY-MM-DD), or null.
        (
          SELECT TO_CHAR(MAX(lv.visit_date), 'YYYY-MM-DD')
          FROM visits lv
          WHERE lv.patient_id = p.id
        ) AS last_visit_date,
        -- When the latest visit was registered: orders patients seen on the same day, newest first.
        (
          SELECT lv.created_at
          FROM visits lv
          WHERE lv.patient_id = p.id
          ORDER BY lv.visit_date DESC, lv.created_at DESC
          LIMIT 1
        ) AS last_visit_at,
        -- In today's queue here: the open visit and the station it waits at (null when not queued).
        q.visit_id AS queue_visit_id, q.station AS current_station, q.with_family,
        -- Finished today and not in the queue: the latest finished visit of today, where the patient
        -- left (the station they were waiting at when discharged, else the last one they finished),
        -- and the stations it went to in order (to bring the patient back).
        f.visit_id AS finished_visit_id, f.station AS finished_station, f.route AS finished_stations,
        -- Queue number on the day shown: the date filter's day, else today (the latest visit that day).
        qn.queue_no
      FROM patients p
      LEFT JOIN LATERAL (
        SELECT v.id AS visit_id, ${currentStationSql('v')} AS station,
          -- At that station only to go along with their family (utils/familyMoves.js).
          v.with_family_at IS NOT NULL AS with_family
        FROM visits v
        WHERE v.patient_id = p.id
          AND v.visit_date = $1::date AND v.completed_at IS NULL
        ORDER BY v.id DESC LIMIT 1
      ) q ON TRUE
      LEFT JOIN LATERAL (
        SELECT v.id AS visit_id,
          COALESCE(
            (SELECT s.station FROM visit_stations s
             WHERE s.visit_id = v.id AND s.completed_at IS NULL ORDER BY s.position LIMIT 1),
            (SELECT s.station FROM visit_stations s
             WHERE s.visit_id = v.id AND s.completed_at IS NOT NULL
             ORDER BY s.completed_at DESC, s.position DESC LIMIT 1)
          ) AS station,
          (SELECT json_agg(s.station ORDER BY ${routeOrderSql('s.')})
           FROM visit_stations s WHERE s.visit_id = v.id) AS route
        FROM visits v
        WHERE q.visit_id IS NULL AND v.patient_id = p.id
          AND v.visit_date = $1::date AND v.completed_at IS NOT NULL
        ORDER BY v.completed_at DESC, v.id DESC LIMIT 1
      ) f ON TRUE
      LEFT JOIN LATERAL (
        SELECT v.queue_no FROM visits v
        WHERE v.patient_id = p.id AND v.visit_date = ${visit_date ? '$3' : '$1'}::date
        ORDER BY v.created_at DESC, v.id DESC LIMIT 1
      ) qn ON TRUE
      WHERE ${patientOnDaySql('p.id', '$2')}
      ${visitFilter}
      ORDER BY p.english_name ASC
    `;
    const result = await db.query(queryText, values);
    res.status(200).json(result.rows)

  } catch (err) {
    console.error('Error fetching patients:', err);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});
router.get('/search', authenticateToken, requireRole(['any']), async (req, res) => {
  const { q } = req.query;

  if (!q) {
    return res.status(400).json({ error: 'Search query "q" is required' });
  }

  try {
    const escaped = q.replace(/[%_\\]/g, '\\$&');
    const searchTerm = `%${escaped}%`;
    const queryText = `
      SELECT * FROM patients p
      WHERE (english_name ILIKE $1 OR khmer_name ILIKE $1)
        AND ${patientOnDaySql('p.id', '$2')}
      LIMIT 10
    `;
    const result = await db.query(queryText, [searchTerm, req.user.scope_date ?? null]);
    res.status(200).json(result.rows);
  } catch (err) {
    console.error('Error searching patients:', err);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

// GET /api/patients/lookup?q=... - returning patients whose English
// or Khmer name contains q (at least 3 letters), for linking a registration to an earlier record.
// Open to screening-day accounts for every patient, since a villager who came on an earlier trip must
// be found to be queued, so it returns only what identifies them, never clinical data.
const LOOKUP_MIN_LENGTH = 3;
router.get('/lookup', authenticateToken, requireRole(['any']), async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (q.length < LOOKUP_MIN_LENGTH) return res.status(200).json([]);
  const { rows } = await db.query(
    `SELECT id, face_id, english_name, khmer_name,
            TO_CHAR(date_of_birth, 'YYYY-MM-DD') AS date_of_birth, date_of_birth_estimated, sex, address, phone_number, nid, family
     FROM patients
     WHERE english_name ILIKE $1 OR khmer_name ILIKE $1
     ORDER BY english_name ASC LIMIT 10`,
    [`%${q.replace(/[%_\\]/g, '\\$&')}%`]
  );
  res.status(200).json(rows);
});

// (patient id) -> patient details
router.get('/:id', authenticateToken, requireRole(['any']), async (req, res) => {
  const { id } = req.params;

  if (!id || !Number.isInteger(Number(id)) || Number(id) < 1) {
    return res.status(400).json({ error: 'Patient id must be a positive integer' });
  }

  try {
    const queryText = `
      SELECT p.*
      FROM patients p
      WHERE p.id = $1
    `;

    const result = await db.query(queryText, [id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Patient not found' });
    }

    res.status(200).json(result.rows[0]);

  } catch (err) {
    console.error('Error fetching patient:', err);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

module.exports = router;
