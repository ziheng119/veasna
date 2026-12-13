const { validConditions } = require('../utils/consultationConditions');
const { readDoctorName, MAX_DOCTOR_NAME } = require('../utils/consultDoctor');
const { validateSignature } = require('../utils/referralSignature');
const { parseReferralFilter } = require('../utils/referralFilter');
// routes/visits.js
const express = require('express');
const router = express.Router();
const { integerParams, toPositiveInt, isRequestId, optionalNid, NID_MAX_LENGTH } = require('../utils/validation');
// Non-integer IDs in the URL are rejected with 400 before reaching the database.
integerParams(router, ['id', 'visit_id']);
const db = require('../config/db');
const { authenticateToken, requireRole } = require('../routes/auth');
const { normalizeSexToEnum } = require('../utils/sex');
const { currentVisitDate, lockQueue, getNextQueueNo } = require('../utils/queueNumber');
const { REGISTRATION_STATIONS, DEFAULT_REGISTRATION_STATIONS, normalizeStations } = require('../utils/stations');
const { normalizeSnellenFields } = require('../utils/snellen');
const { textOrEmpty, dateOrNull } = require('../utils/partialFields');
const { TB_MIN_RED_FLAGS, normalizeRedFlags, rejectUnsavableVisit, flagTb, observeTb, TB_ROUTE } = require('../utils/tb');
const { normalizeVitals } = require('../utils/vitals');
const { readBirthDate } = require('../utils/birthDate');
const { visitOnDaySql } = require('../utils/dayScope');
const { normalizeStickerColour, getOptions } = require('../utils/formOptions');
const { canEditSavedRecords } = require('../utils/permissions');
const { rejectChangedRecord } = require('../utils/recordVersion');

// What POST /api/visits answers: the queued visit, as the registration desk shows it.
function registrationResponse(visit, age) {
  return {
    visit_id: visit.visit_id,
    patient_id: visit.patient_id,
    queue_no: visit.queue_no,
    sticker_colour: visit.sticker_colour,
    family: visit.family ?? null,
    current_station: visit.current_station,
    tb_status: visit.tb_status,
    english_name: visit.english_name,
    khmer_name: visit.khmer_name,
    age,
    sex: visit.sex,
    timestamp: new Date(visit.created_at).toLocaleTimeString(),
  };
}

// The visit an earlier request with this id registered, or null.
async function findRegistration(client, requestId) {
  const { rows } = await client.query(`
    SELECT v.id AS visit_id, v.patient_id, v.queue_no, v.sticker_colour, v.created_at,
      p.english_name, p.khmer_name, p.sex, p.family, NULLIF(tb.status, 'observed') AS tb_status,
      (SELECT s.station FROM visit_stations s WHERE s.visit_id = v.id
        ORDER BY (s.completed_at IS NOT NULL), s.position LIMIT 1) AS current_station
    FROM visits v
    JOIN patients p ON p.id = v.patient_id
    LEFT JOIN tb_screening tb ON tb.visit_id = v.id
    WHERE v.request_id = $1`, [requestId]);
  return rows[0] ?? null;
}

// Saved referrals to print, for a day, a period or every date (utils/referralFilter.js). Includes
// completed visits and unsigned drafts, not just patients still queued. An account without
// view_past_visits gets only its day's visits. Ordered by visit date, then registration.
router.get('/referrals', authenticateToken, async (req, res) => {
  const filter = parseReferralFilter(req.query);
  if (filter.error) return res.status(400).json({ error: filter.error });
  try {
    const { rows } = await db.query(`
      SELECT r.visit_id, r.referral_type, r.illness, r.duration, r.reason,
        TO_CHAR(r.referral_date, 'YYYY-MM-DD') AS referral_date,
        r.signature, r.signer_name, r.signer_id, r.signed_at, r.doctor_name,
        p.id AS patient_id, p.english_name, p.khmer_name, p.sex, p.address,
        TO_CHAR(p.date_of_birth, 'YYYY-MM-DD') AS date_of_birth, p.date_of_birth_estimated, h.has_hef, h.has_nssf, h.has_at_risk_card,
        TO_CHAR(v.visit_date, 'YYYY-MM-DD') AS visit_date
      FROM referral r
      JOIN visits v ON v.id = r.visit_id
      JOIN patients p ON p.id = v.patient_id
      LEFT JOIN hef h ON h.visit_id = v.id
      WHERE ($1::date IS NULL OR v.visit_date >= $1::date)
        AND ($2::date IS NULL OR v.visit_date <= $2::date)
        AND ($3::date IS NULL OR v.visit_date = $3::date)
        AND ($4::int[] IS NULL OR r.visit_id = ANY($4::int[]))
      ORDER BY v.visit_date ASC, v.created_at ASC, v.id ASC
    `, [filter.from, filter.to, req.user.visit_scope_date ?? null, filter.visitIds ?? null]);
    res.setHeader('Cache-Control', 'no-store');
    res.json(rows);
  } catch (error) {
    console.error('Referral retrieval failed:', error);
    res.status(500).json({ error: 'Unable to load referrals' });
  }
});

// POST /api/visits (Create a new patient visit)
router.post('/', authenticateToken, requireRole(['any']), async (req, res) => {
    const last_updated_by = req.user.id;
    const { patientInfo, vitals, hef } = req.body;
    // Stations the patient is indicated for, from those offered at registration (Physiotherapy is
    // chosen at Consultation and Pharmacy is added on prescribing). Optional: defaults to
    // DEFAULT_REGISTRATION_STATIONS.
    const stations = req.body.stations === undefined
        ? [...DEFAULT_REGISTRATION_STATIONS]
        : normalizeStations(req.body.stations, REGISTRATION_STATIONS);
    // Optional TB red flags: { red_flags: [...], notes }. With TB_MIN_RED_FLAGS or more the visit is
    // flagged for suspected TB: it goes only to Consultation, whatever stations were ticked, and is
    // marked in red in every queue. With fewer they are kept as observed symptoms, not a flag.
    const tb = req.body.tb ?? null;
    const tbRedFlags = tb ? normalizeRedFlags(tb.red_flags) : [];
    const normalizedPatientSex = normalizeSexToEnum(patientInfo?.sex);
    // Present only when registering a new visit for an existing patient.
    const existingPatientId = patientInfo?.id == null || patientInfo.id === '' ? null : toPositiveInt(patientInfo.id);
    // The queue number is always the next one for the date (assigned below). A
    // visit.queue_no sent by an older client is ignored; families are grouped from the queue (routes/family.js).

    if (existingPatientId === null && patientInfo?.id != null && patientInfo.id !== '') {
        return res.status(400).json({ error: 'patientInfo.id must be a positive integer.' });
    }

    // Same required fields as the registration form, so other clients cannot save nameless records.
    if (!existingPatientId && (typeof patientInfo.english_name !== 'string' || !patientInfo.english_name.trim())) {
        return res.status(400).json({ error: 'patientInfo.english_name is required.' });
    }
    if (!existingPatientId && normalizedPatientSex === null) {
        return res.status(400).json({ error: 'patientInfo.sex is required. Use M or F.' });
    }

    // A date of birth, or an age when the patient doesn't know it (saved as 1 Jan, estimated), or neither.
    const birth = readBirthDate(patientInfo);
    if (birth.error) return res.status(400).json({ error: `patientInfo.${birth.error}` });

    // Optional Cambodian National Identity Card number; blank or left out (an older app) is not given.
    const nid = optionalNid(patientInfo.nid);
    if (nid === undefined) {
        return res.status(400).json({ error: `patientInfo.nid must be text of at most ${NID_MAX_LENGTH} characters.` });
    }

    if (!hef || typeof hef !== 'object') {
        return res.status(400).json({ error: 'hef is required.' });
    }
    // The NSSF and at-risk card questions, and "knows about HEF" from an older app: 'yes' or 'no'.
    // Left out, they are saved as not asked.
    const nssf = {};
    for (const field of ['has_nssf', 'uses_hef_nssf', 'has_at_risk_card', 'know_of_hef']) {
        const answer = hef[field];
        if (answer === undefined || answer === null || answer === '') nssf[field] = null;
        else if (answer === 'yes' || answer === 'no') nssf[field] = answer === 'yes';
        else return res.status(400).json({ error: `hef.${field} must be 'yes' or 'no'.` });
    }

    if (!stations || stations.length === 0) {
        return res.status(400).json({ error: `stations must be a non-empty list of: ${REGISTRATION_STATIONS.join(', ')}. Physiotherapy is chosen at Consultation and Pharmacy is added on prescribing.` });
    }

    if (tb !== null && (typeof tb !== 'object' || tbRedFlags === null)) {
        return res.status(400).json({ error: 'tb must be an object with red_flags as a list of text.' });
    }
    const tbFlagged = tb !== null && tbRedFlags.length >= TB_MIN_RED_FLAGS;
    const tbNotes = textOrEmpty(tb?.notes);
    const tbObserved = tb !== null && !tbFlagged && (tbRedFlags.length > 0 || tbNotes !== '');

    // Optional one-off id from the device: a registration sent again with the same id (because the
    // device never got the answer) returns the first one instead of queuing the patient twice.
    const requestId = req.body.request_id ?? null;
    if (requestId !== null && !isRequestId(requestId)) {
        return res.status(400).json({ error: 'request_id must be 8 to 64 letters, digits, - or _.' });
    }

    if (patientInfo?.sex != null && String(patientInfo.sex).trim() !== '' && normalizedPatientSex === null) {
        return res.status(400).json({ error: 'Invalid patientInfo.sex. Use M or F.' });
    }

    const normalizedVitals = normalizeVitals(vitals);
    if (normalizedVitals.error) {
        return res.status(400).json({ error: normalizedVitals.error });
    }

    // Optional colour of the sticker given at registration (sticker_colours on Station data).
    let stickerColour;
    try {
        stickerColour = await normalizeStickerColour(req.body.sticker_colour);
    } catch (err) {
        console.error('Failed to load sticker colours:', err);
        return res.status(500).json({ error: 'Internal Server Error' });
    }
    if (stickerColour.error) {
        return res.status(400).json({ error: stickerColour.error });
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

        const visitDate = currentVisitDate();
        // Held until commit: registrations go one at a time, so each gets its own queue number, and
        // a registration sent twice or a patient queued twice is caught here.
        await lockQueue(client);
        if (requestId) {
            const earlier = await findRegistration(client, requestId);
            if (earlier) {
                await client.query('ROLLBACK');
                return res.status(200).json({ ...registrationResponse(earlier, patientInfo.age), repeated: true });
            }
        }
        if (existingPatientId) {
            const { rows: [open] } = await client.query(
                `SELECT id, queue_no FROM visits
                 WHERE patient_id = $1 AND visit_date = $2 AND completed_at IS NULL
                 ORDER BY id LIMIT 1`,
                [existingPatientId, visitDate]
            );
            if (open) {
                await client.query('ROLLBACK');
                return res.status(409).json({
                    error: `This patient is already in today's queue as number ${open.queue_no}.`,
                    visit_id: open.id,
                    queue_no: open.queue_no,
                });
            }
        }

        // Step 1: Insert or Find/Update the patient
        let patientId = existingPatientId;
        if (!patientId) {
            const patientQuery = `
                INSERT INTO patients (english_name, khmer_name, date_of_birth, sex, address, phone_number, last_updated_by, nid,
                    date_of_birth_estimated)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
                RETURNING id;
            `;
            // face_id is generated by a database trigger from the names and date of birth.
            const patientValues = [
                patientInfo.english_name,
                patientInfo.khmer_name,
                birth.date,
                normalizedPatientSex,
                patientInfo.address,
                patientInfo.phone_number,
                last_updated_by,
                nid,
                birth.estimated
            ];
            const patientResult = await client.query(patientQuery, patientValues);
            patientId = patientResult.rows[0].id;
        } else if (canEditSavedRecords(req.user.role)) {
            // A typed date replaces any saved one. A typed age only replaces a missing or estimated
            // date, never one the patient gave. Neither keeps what is saved.
            await client.query(
                `UPDATE patients SET
                    english_name = COALESCE($1, english_name),
                    khmer_name = COALESCE($2, khmer_name),
                    date_of_birth = CASE
                        WHEN $3::date IS NULL THEN date_of_birth
                        WHEN NOT $10 OR date_of_birth IS NULL OR date_of_birth_estimated THEN $3::date
                        ELSE date_of_birth END,
                    date_of_birth_estimated = CASE
                        WHEN $3::date IS NULL THEN date_of_birth_estimated
                        WHEN NOT $10 OR date_of_birth IS NULL OR date_of_birth_estimated THEN $10
                        ELSE date_of_birth_estimated END,
                    sex = COALESCE($4, sex),
                    address = COALESCE($5, address),
                    phone_number = COALESCE($6, phone_number),
                    last_updated_by = $7,
                    nid = COALESCE($9, nid)
                WHERE id = $8`,
                [
                    patientInfo.english_name || null,
                    patientInfo.khmer_name || null,
                    birth.date,
                    normalizedPatientSex,
                    patientInfo.address || null,
                    patientInfo.phone_number || null,
                    last_updated_by,
                    patientId,
                    nid,
                    birth.estimated
                ]
            );
        }

        // Step 2: Insert into visits table (the queue is locked above)
        const queueNo = await getNextQueueNo(client, visitDate);
        const visitQuery = `
            INSERT INTO visits (patient_id, queue_no, visit_date, last_updated_by, sticker_colour, request_id)
            VALUES ($1, $2, $3, $4, $5, $6)
            RETURNING id, created_at;
        `;
        const visitValues = [
            patientId,
            queueNo,
            visitDate,
            last_updated_by,
            stickerColour.value,
            requestId
        ];
        const visitResult = await client.query(visitQuery, visitValues);
        const visitId = visitResult.rows[0].id;
        const visitTimestamp = visitResult.rows[0].created_at;

        // Step 2b: Queue the visit at its first station; later stations are entered as each one completes
        const route = tbFlagged ? TB_ROUTE : stations;
        for (const [index, station] of route.entries()) {
            await client.query(
                `INSERT INTO visit_stations (visit_id, station, position, entered_at, last_updated_by)
                 VALUES ($1, $2, $3, CASE WHEN $4 THEN NOW() END, $5)`,
                [visitId, station, index + 1, index === 0, last_updated_by]
            );
        }

        if (tbFlagged) {
            await flagTb(client, visitId, { redFlags: tbRedFlags, notes: tbNotes }, last_updated_by);
        } else if (tbObserved) {
            await observeTb(client, visitId, { redFlags: tbRedFlags, notes: tbNotes }, last_updated_by);
        }

        // Step 3: Insert into vitals table
        const vitalsQuery = `
            INSERT INTO vitals (visit_id, height, weight, bmi, below_3rd_percentile, bp_systolic, bp_diastolic, temperature, notes, last_updated_by,
                bp_systolic_2, bp_diastolic_2)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12);
        `;
        const v = normalizedVitals.values;
        const vitalsValues = [
            visitId,
            v.height,
            v.weight,
            v.bmi,
            v.below_3rd_percentile,
            v.bp_systolic,
            v.bp_diastolic,
            v.temperature,
            v.notes,
            last_updated_by,
            v.bp_systolic_2,
            v.bp_diastolic_2
        ];
        await client.query(vitalsQuery, vitalsValues);

        // Step 4: Insert into HEF table
        const hefQuery = `
            INSERT INTO hef (visit_id, know_of_hef, has_hef, has_nssf, uses_hef_nssf, notes, last_updated_by, has_at_risk_card)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8);
        `;
        const hefValues = [
            visitId,
            nssf.know_of_hef,
            hef.has_hef === 'yes',
            nssf.has_nssf,
            nssf.uses_hef_nssf,
            hef.notes,
            last_updated_by,
            nssf.has_at_risk_card,
        ];
        await client.query(hefQuery, hefValues);

        await client.query('COMMIT');

        res.status(201).json(registrationResponse({
            visit_id: visitId,
            patient_id: patientId,
            queue_no: queueNo,
            sticker_colour: stickerColour.value,
            current_station: route[0],
            tb_status: tbFlagged ? 'suspected' : null,
            english_name: patientInfo.english_name,
            khmer_name: patientInfo.khmer_name,
            sex: normalizedPatientSex ?? patientInfo.sex ?? null,
            created_at: visitTimestamp,
        }, patientInfo.age));

    } catch (err) {
        try { await client.query('ROLLBACK'); } catch (_) {}
        if (err && err.code === '23505' && err.constraint === 'visits_request_id_key') {
            return res.status(409).json({ error: 'This registration was already saved. Check the queue before registering again.' });
        }
        if (err && err.code === '23505') {
            return res.status(409).json({ error: 'Duplicate queue number for this date' });
        }
        if (err && err.code === '23503') {
            return res.status(400).json({ error: 'The patient no longer exists. Refresh and try again.' });
        }
        console.error('Error in registration transaction:', err);
        res.status(500).json({ error: 'Failed to register patient' });
    } finally {
        client.release();
    }
});

// === SHARED ACROSS SEVA, PHYSIO, DOC CONSULT ===

// GET: vitals
router.get('/vitals/:id/:visit_id', authenticateToken, requireRole(['any']), async (req, res) => {
  const { id } = req.params;
  const { visit_id } = req.params;

  if (!id || !visit_id) {
    return res.status(400).json({ error: 'Patient and visit ids are required' });
  }

  try {
    const queryText = `
      SELECT v.*
      FROM vitals v
      INNER JOIN visits vi ON vi.id = v.visit_id
      WHERE vi.patient_id = $1 AND vi.id = $2
    `;

    const result = await db.query(queryText, [id, visit_id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Vitals not found' });
    }

    res.status(200).json(result.rows[0]);

  } catch (err) {
    console.error('Error fetching patient vitals:', err);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

// GET: history
router.get('/history/:id/:visit_id', authenticateToken, requireRole(['any']), async (req, res) => {
  const { id, visit_id } = req.params;

  if (!id || !visit_id) {
    return res.status(400).json({ error: 'Patient and visit ids are required' });
  }

  try {
    const queryText = `
      SELECT h.*
      FROM history h
      INNER JOIN visits vi ON vi.id = h.visit_id
      WHERE vi.patient_id = $1 AND vi.id = $2
    `;

    const result = await db.query(queryText, [id, visit_id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'History not found' });
    }

    res.status(200).json(result.rows[0]);

  } catch (err) {
    console.error('Error fetching patient history:', err);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

// GET: visual_acuity
router.get('/visual-acuity/:id/:visit_id', authenticateToken, requireRole(['any']), async (req, res) => {
  const { id, visit_id } = req.params;

  if (!id || !visit_id) {
    return res.status(400).json({ error: 'Patient id and Visit id are required' });
  }

  try {
    const queryText = `
      SELECT va.*
      FROM visual_acuity va
      INNER JOIN visits vi ON vi.id = va.visit_id
      WHERE vi.patient_id = $1 AND va.visit_id = $2
    `;

    const result = await db.query(queryText, [id, visit_id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Visual acuity data not found for this patient/visit" });
    }

    res.status(200).json(result.rows[0]); // one record per visit
  } catch (err) {
    console.error('Error fetching visual acuity:', err);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

// GET: presenting complaints
router.get('/presenting-complaint/:id/:visit_id', authenticateToken, requireRole(['any']), async (req, res) => {
  const { id, visit_id } = req.params;

  if (!id || !visit_id) {
    return res.status(400).json({ error: 'Patient id and Visit id are required' });
  }

  try {
    const queryText = `
      SELECT pc.*
      FROM presenting_complaint pc
      INNER JOIN visits vi ON vi.id = pc.visit_id
      WHERE vi.patient_id = $1 AND pc.visit_id = $2
    `;

    const result = await db.query(queryText, [id, visit_id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Presenting complaint not found for this patient/visit" });
    }

    res.status(200).json(result.rows[0]); // one record per visit
  } catch (err) {
    console.error('Error fetching presenting complaint:', err);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

// === DENTAL === //
// What the dental students did, and whether the doctor should refer the patient on. The doctor sees
// both on the Consult page. One record per visit; any account may create or change it.

// GET /api/visits/dental/:visit_id - the record, or null before the first save
router.get('/dental/:visit_id', authenticateToken, async (req, res) => {
  const visitId = toPositiveInt(req.params.visit_id);
  if (!visitId) return res.status(400).json({ error: 'Invalid visit_id' });
  try {
    const { rows } = await db.query(
      `SELECT d.visit_id, d.notes, d.referral_needed, d.last_updated_at, u.username AS last_updated_by
       FROM dental d LEFT JOIN users u ON u.id = d.last_updated_by
       WHERE d.visit_id = $1`,
      [visitId]
    );
    res.status(200).json(rows[0] || null);
  } catch (err) {
    console.error('Error fetching dental notes:', err);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

// POST /api/visits/dental/:visit_id - Body: { notes, referral_needed }
router.post('/dental/:visit_id', authenticateToken, async (req, res) => {
  if (await rejectUnsavableVisit(db, res, req.params.visit_id)) return;
  if (await rejectChangedRecord(db, res, 'dental', req.params.visit_id, req.body.expected_updated_at)) return;
  const referralNeeded = req.body.referral_needed ?? false;
  if (typeof referralNeeded !== 'boolean') {
    return res.status(400).json({ error: 'referral_needed must be true or false' });
  }
  try {
    const { rows } = await db.query(
      `INSERT INTO dental (visit_id, notes, referral_needed, last_updated_by)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (visit_id) DO UPDATE SET
         notes = EXCLUDED.notes,
         referral_needed = EXCLUDED.referral_needed,
         last_updated_by = EXCLUDED.last_updated_by,
         last_updated_at = NOW()
       -- Any verified role may update a saved record (utils/permissions.js canEditSavedRecords).
       WHERE ${canEditSavedRecords(req.user.role)}
       RETURNING visit_id, notes, referral_needed, last_updated_at, last_updated_by`,
      [toPositiveInt(req.params.visit_id), textOrEmpty(req.body.notes), referralNeeded, req.user.id]
    );
    if (!rows.length) return res.status(403).json({ error: 'This account cannot edit saved records.' });
    res.status(200).json(rows[0]);
  } catch (err) {
    console.error('Error saving dental notes:', err);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

// === SEVA === //
// GET: seva
router.get("/seva/:visit_id", authenticateToken, async (req, res) => {
  const { visit_id } = req.params;

  // Validate visit_id
  const visitIdNum = parseInt(visit_id, 10);
  if (isNaN(visitIdNum)) {
    return res.status(400).json({ error: "Invalid visit_id" });
  }

  const query = `
    SELECT
      id,
      visit_id,
      left_with_pinhole_new,
      right_with_pinhole_new,
      left_without_pinhole_new,
      right_without_pinhole_new,
      left_with_glasses_new,
      right_with_glasses_new,
      diagnosis,
      date_of_referral,
      referral,
      refer_optician,
      notes,
      last_updated_by,
      last_updated_at,
      created_at
    FROM seva
    WHERE visit_id = $1;
  `;

  try {
    const { rows } = await db.query(query, [visitIdNum]);

    if (rows.length === 0) {
      return res.status(200).json(null);
    }

    res.status(200).json(rows[0]);
  } catch (err) {
    console.error("❌ Error fetching SEVA record:", err);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

// GET: patients that Seva has marked for referral, newest visit first
router.get('/seva-referrals', authenticateToken, async (req, res) => {
  try {
    const { rows } = await db.query(
      `
      SELECT
        s.visit_id,
        s.referral,
        s.diagnosis,
        s.date_of_referral,
        v.visit_date,
        v.queue_no,
        p.id AS patient_id,
        p.english_name,
        p.khmer_name,
        p.date_of_birth,
        p.date_of_birth_estimated,
        p.sex,
        p.phone_number,
        p.face_id
      FROM seva s
      JOIN visits v ON v.id = s.visit_id
      JOIN patients p ON p.id = v.patient_id
      WHERE s.referral IS NOT NULL
        AND ${visitOnDaySql('v.visit_date', '$1')}
      ORDER BY v.visit_date DESC, s.last_updated_at DESC
      `,
      [req.user.visit_scope_date ?? null]
    );
    res.status(200).json(rows);
  } catch (err) {
    console.error('Error fetching SEVA referrals:', err);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

// UPSERT: seva
router.post('/seva/:visit_id', authenticateToken, async (req, res) => {
  const { visit_id } = req.params;

  // Ensure visit_id is numeric
  if (!visit_id) {
    return res.status(400).json({ error: "visit_id is required" });
  }
  if (await rejectUnsavableVisit(db, res, visit_id)) return;
  if (await rejectChangedRecord(db, res, 'seva', visit_id, req.body.expected_updated_at)) return;

  const {
    diagnosis,
    date_of_referral,
    notes = "",
  } = req.body;

  // Who needs referring: null/blank means no referral.
  const referral = req.body.referral === undefined || req.body.referral === '' ? null : req.body.referral;
  // A choice on the current list, or the one this visit was saved with (it may since have been
  // renamed off the list on the Station data page).
  if (referral !== null) {
    let choices, saved;
    try {
      choices = (await getOptions('seva_referrals')).map(option => option.id);
      saved = (await db.query('SELECT referral FROM seva WHERE visit_id = $1', [toPositiveInt(visit_id)])).rows[0]?.referral;
    } catch (err) {
      console.error('Error checking the Partner NGO referral:', err);
      return res.status(500).json({ error: 'Internal Server Error' });
    }
    if (typeof referral !== 'string' || (!choices.includes(referral) && referral !== saved)) {
      return res.status(400).json({ error: `referral must be one of: ${choices.join(', ')}, or blank.` });
    }
  }

  const SEVA_READINGS = [
    'left_with_pinhole_new',
    'right_with_pinhole_new',
    'left_without_pinhole_new',
    'right_without_pinhole_new',
    // Optional: only for patients who brought their glasses.
    'left_with_glasses_new',
    'right_with_glasses_new',
  ];
  // A reading saved in feet (before metres) may be sent back unchanged.
  let savedReadings;
  try {
    savedReadings = (await db.query(`SELECT ${SEVA_READINGS.join(', ')} FROM seva WHERE visit_id = $1`,
      [toPositiveInt(visit_id)])).rows[0] ?? {};
  } catch (err) {
    console.error('Error loading the saved Partner NGO readings:', err);
    return res.status(500).json({ error: 'Internal Server Error' });
  }
  const acuity = normalizeSnellenFields(req.body, SEVA_READINGS, savedReadings);
  if (acuity.error) {
    return res.status(400).json({ error: acuity.error });
  }
  const {
    left_with_pinhole_new,
    right_with_pinhole_new,
    left_without_pinhole_new,
    right_without_pinhole_new,
    left_with_glasses_new,
    right_with_glasses_new,
  } = acuity.values;
  // "Send to optician" (under "Suspected myopia"): true or false; left out (an older client), a
  // saved record keeps its value.
  const referOptician = req.body.refer_optician ?? null;
  if (referOptician !== null && typeof referOptician !== 'boolean') {
    return res.status(400).json({ error: 'refer_optician must be true or false' });
  }

  const last_updated_by = req.user.id;

  const query = `
    INSERT INTO seva (
      visit_id,
      left_with_pinhole_new,
      right_with_pinhole_new,
      left_without_pinhole_new,
      right_without_pinhole_new,
      diagnosis,
      date_of_referral,
      notes,
      last_updated_by,
      referral,
      left_with_glasses_new,
      right_with_glasses_new,
      refer_optician
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, COALESCE($13::boolean, FALSE))
    ON CONFLICT (visit_id) DO UPDATE SET
      left_with_pinhole_new = EXCLUDED.left_with_pinhole_new,
      right_with_pinhole_new = EXCLUDED.right_with_pinhole_new,
      left_without_pinhole_new = EXCLUDED.left_without_pinhole_new,
      right_without_pinhole_new = EXCLUDED.right_without_pinhole_new,
      left_with_glasses_new = EXCLUDED.left_with_glasses_new,
      right_with_glasses_new = EXCLUDED.right_with_glasses_new,
      diagnosis = EXCLUDED.diagnosis,
      date_of_referral = EXCLUDED.date_of_referral,
      referral = EXCLUDED.referral,
      refer_optician = COALESCE($13::boolean, seva.refer_optician),
      notes = EXCLUDED.notes,
      last_updated_by = EXCLUDED.last_updated_by,
      last_updated_at = NOW()
    -- Any verified role may update a saved row (utils/permissions.js canEditSavedRecords).
    WHERE ${canEditSavedRecords(req.user.role)}
    RETURNING *;
  `;

  try {
    const { rows } = await db.query(query, [
      visit_id,
      left_with_pinhole_new,
      right_with_pinhole_new,
      left_without_pinhole_new,
      right_without_pinhole_new,
      textOrEmpty(diagnosis),
      dateOrNull(date_of_referral),
      textOrEmpty(notes),
      last_updated_by,
      referral,
      left_with_glasses_new,
      right_with_glasses_new,
      referOptician,
    ]);

    if (rows.length === 0) {
      return res.status(403).json({ error: 'This account cannot edit saved records.' });
    }

    res.status(200).json(rows[0]);
  } catch (err) {
    console.error("❌ Error upserting seva:", err);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

// === PHYSIOTHERAPY === //

// GET physiotherapy
router.get("/physiotherapy/:visit_id", authenticateToken, async (req, res) => {
  const { visit_id } = req.params;

  // Validate visit_id
  const visitIdNum = parseInt(visit_id, 10);
  if (isNaN(visitIdNum)) {
    return res.status(400).json({ error: "Invalid visit_id" });
  }

  try {
    // Fetch physiotherapy record
    const physioQuery = `
      SELECT
        id,
        visit_id,
        notes,
        last_updated_by,
        last_updated_at,
        created_at
      FROM physiotherapy
      WHERE visit_id = $1;
    `;
    const physioResult = await db.query(physioQuery, [visitIdNum]);

    if (physioResult.rows.length === 0) {
      return res.status(200).json(null);
    }

    const physio = physioResult.rows[0];

    // Fetch painpoints
    const painpointsQuery = `
      SELECT
        id,
        x_coord,
        y_coord,
        last_updated_by,
        last_updated_at,
        created_at
      FROM painpoints
      WHERE physiotherapy_id = $1;
    `;
    const painpointsResult = await db.query(painpointsQuery, [physio.id]);

    // Map snake_case to camelCase
    const painpoints = painpointsResult.rows.map(pp => ({
      id: pp.id,
      xCoord: pp.x_coord,
      yCoord: pp.y_coord,
      lastUpdatedBy: pp.last_updated_by,
      lastUpdatedAt: pp.last_updated_at,
      createdAt: pp.created_at,
    }));

    const response = {
      id: physio.id,
      visitId: physio.visit_id,
      notes: physio.notes,
      lastUpdatedBy: physio.last_updated_by,
      lastUpdatedAt: physio.last_updated_at,
      createdAt: physio.created_at,
      painpoints,
    };

    res.status(200).json(response);

  } catch (err) {
    console.error("❌ Error fetching physiotherapy with painpoints:", err);
    res.status(500).json({ error: "Internal Server Error" });
  }
});


// UPSERT physiotherapy
router.post("/physiotherapy/:visit_id", authenticateToken, async (req, res) => {
  const { visit_id } = req.params;

  if (!visit_id) {
    return res.status(400).json({ error: "visit_id is required" });
  }
  if (await rejectUnsavableVisit(db, res, visit_id)) return;
  if (await rejectChangedRecord(db, res, 'physiotherapy', visit_id, req.body.expected_updated_at)) return;

  const { notes = "", painpoints = [] } = req.body;
  if (painpoints !== undefined && !Array.isArray(painpoints)) {
    return res.status(400).json({ error: 'painpoints must be an array' });
  }
  const last_updated_by = req.user.id;

  let client;
  try {
    client = await db.pool.connect();
  } catch (err) {
    console.error('Failed to acquire database connection:', err);
    return res.status(500).json({ error: 'Database connection unavailable' });
  }
  try {
    await client.query('BEGIN');

    const physioQuery = `
      INSERT INTO physiotherapy (visit_id, notes, last_updated_by)
      VALUES ($1, $2, $3)
      ON CONFLICT (visit_id) DO UPDATE SET
        notes = EXCLUDED.notes,
        last_updated_by = EXCLUDED.last_updated_by,
        last_updated_at = NOW()
      WHERE ${canEditSavedRecords(req.user.role)}
    RETURNING id, visit_id, notes, last_updated_by, last_updated_at, created_at;
    `;
    const { rows } = await client.query(physioQuery, [visit_id, notes, last_updated_by]);
    if (!rows.length) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'This account cannot edit saved records.' });
    }
    const physio = rows[0];

    await client.query("DELETE FROM painpoints WHERE physiotherapy_id = $1", [physio.id]);

    for (const pp of painpoints) {
      const x = parseFloat(pp.xCoord);
      const y = parseFloat(pp.yCoord);
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Each painpoint must have valid numeric xCoord and yCoord' });
      }
      await client.query(
        `INSERT INTO painpoints (physiotherapy_id, x_coord, y_coord, last_updated_by)
         VALUES ($1, $2, $3, $4)`,
        [physio.id, x, y, last_updated_by]
      );
    }

    const { rows: painpointRows } = await client.query(
      `SELECT id, x_coord, y_coord, last_updated_by, last_updated_at, created_at
       FROM painpoints
       WHERE physiotherapy_id = $1`,
      [physio.id]
    );

    await client.query('COMMIT');

    res.status(200).json({
      notes: physio.notes,
      lastUpdatedBy: physio.last_updated_by,
      lastUpdatedAt: physio.last_updated_at,
      createdAt: physio.created_at,
      painpoints: painpointRows.map(pp => ({
        id: pp.id,
        xCoord: pp.x_coord,
        yCoord: pp.y_coord,
        lastUpdatedBy: pp.last_updated_by,
        lastUpdatedAt: pp.last_updated_at,
        createdAt: pp.created_at,
      })),
    });

  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    console.error("Error upserting physiotherapy:", err);
    res.status(500).json({ error: "Internal Server Error" });
  } finally {
    client.release();
  }
});

// === DOCTOR'S CONSULTATION == //

// GET: consultation
router.get("/consultation/:visit_id", authenticateToken, async (req, res) => {
  const { visit_id } = req.params;

  // Validate visit_id
  const visitIdNum = parseInt(visit_id, 10);
  if (isNaN(visitIdNum)) {
    return res.status(400).json({ error: "Invalid visit_id" });
  }

  const query = `
    SELECT
      c.id,
      c.visit_id,
      c.notes,
      c.condition_categories,
      c.doctor_names,
      c.prescription,
      c.require_referral,
      c.last_updated_by,
      c.last_updated_at,
      c.created_at,
      r.referral_type,
      r.illness,
      r.duration,
      r.reason,
      r.referral_date,
      r.signature, r.signer_name, r.signer_id, r.signed_at, r.doctor_name,
      r.last_updated_at AS referral_updated_at,
      h.has_hef, h.has_nssf, h.has_at_risk_card, h.last_updated_at AS hef_updated_at,
      TO_CHAR(v.visit_date, 'YYYY-MM-DD') AS visit_date
    FROM consultation c
    FULL JOIN referral r ON r.visit_id = c.visit_id
    LEFT JOIN hef h ON h.visit_id = COALESCE(c.visit_id, r.visit_id)
    LEFT JOIN visits v ON v.id = COALESCE(c.visit_id, r.visit_id)
    WHERE COALESCE(c.visit_id, r.visit_id) = $1;
  `;

  try {
    const { rows } = await db.query(query, [visitIdNum]);

    if (rows.length === 0) {
      return res.status(200).json(null);
    }

    const row = rows[0];

    // Optional: generate a weak ETag based on last_updated_at + id
    const etag = `"${row.id}-${new Date(row.last_updated_at).getTime()}-${new Date(row.referral_updated_at).getTime()}-${new Date(row.hef_updated_at).getTime()}"`;
    if (req.headers["if-none-match"] === etag) {
      return res.status(304).end();
    }

    res.setHeader("ETag", etag);
    res.status(200).json(row);
  } catch (err) {
    console.error("❌ Error fetching consultation record:", err);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

// UPSERT: consultation
router.post('/consultation/:visit_id', authenticateToken, async (req, res) => {
  const { visit_id } = req.params;

  if (!visit_id) {
    return res.status(400).json({ error: "visit_id is required" });
  }
  if (await rejectUnsavableVisit(db, res, visit_id)) return;
  if (await rejectChangedRecord(db, res, 'consultation', visit_id, req.body.expected_updated_at)) return;

  const {
    notes,
    prescription,
  } = req.body;

  if (!await validConditions(req.body.condition_categories)) return res.status(400).json({ error: 'Select valid condition categories without duplicates.' });
  // The doctor at this laptop (day accounts are shared): added to the doctors who saved these notes.
  const doctor = readDoctorName(req.body.doctor_name);
  if (doctor.error) return res.status(400).json({ error: doctor.error });
  const conditionsProvided = Object.prototype.hasOwnProperty.call(req.body, 'condition_categories');
  const last_updated_by = req.user.id;

  const query = `
    INSERT INTO consultation (
      visit_id,
      notes,
      prescription,
      condition_categories,
      require_referral,
      doctor_names,
      last_updated_by
    )
    VALUES ($1, $2, $3, $5::text[], EXISTS (SELECT 1 FROM referral WHERE visit_id = $1),
      CASE WHEN $7::text IS NULL THEN '{}'::text[] ELSE ARRAY[$7::text] END, $4)
    ON CONFLICT (visit_id) DO UPDATE SET
      notes = EXCLUDED.notes,
      condition_categories = CASE WHEN $6::boolean THEN EXCLUDED.condition_categories ELSE consultation.condition_categories END,
      doctor_names = CASE WHEN $7::text IS NULL OR $7::text = ANY(consultation.doctor_names)
        THEN consultation.doctor_names ELSE array_append(consultation.doctor_names, $7::text) END,
      prescription = EXCLUDED.prescription,
      require_referral = EXCLUDED.require_referral,
      last_updated_by = EXCLUDED.last_updated_by,
      last_updated_at = NOW()
    WHERE ${canEditSavedRecords(req.user.role)}
    RETURNING *;
  `;

  try {
    const { rows } = await db.query(query, [
      visit_id,
      textOrEmpty(notes),
      textOrEmpty(prescription),
      last_updated_by,
      req.body.condition_categories ?? null,
      conditionsProvided,
      doctor.value,
    ]);

    if (rows.length === 0) {
      return res.status(403).json({ error: 'This account cannot edit saved records.' });
    }

    res.status(200).json(rows[0]);
  } catch (err) {
    console.error("❌ Error upserting consultation:", err);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

// UPSERT: referral
router.post("/referral/:visit_id", authenticateToken, async (req, res) => {
  const { visit_id } = req.params;

  if (!visit_id) {
    return res.status(400).json({ error: "visit_id is required" });
  }
  if (await rejectUnsavableVisit(db, res, visit_id)) return;
  if (await rejectChangedRecord(db, res, 'referral', visit_id, req.body.expected_updated_at)) return;

  const { referralDate, referralType, illness, duration, reason, signature } = req.body;
  if (!validateSignature(signature)) return res.status(400).json({ error: "Invalid signature. Please clear and sign again." });
  // The doctor named on the letter ("Doctor's name" in the pop-up). Blank or missing: none chosen.
  const doctorName = req.body.doctorName == null ? '' : req.body.doctorName;
  if (typeof doctorName !== 'string' || doctorName.trim().length > MAX_DOCTOR_NAME) {
    return res.status(400).json({ error: `Doctor's name must be text of at most ${MAX_DOCTOR_NAME} characters.` });
  }
  const last_updated_by = req.user.id;

  const query = `
    WITH saved AS (INSERT INTO referral (
      visit_id,
      referral_date,
      referral_type,
      illness,
      duration,
      reason,
      last_updated_by, signature, signer_id, signer_name, signed_at, doctor_name
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb,
      CASE WHEN $8::jsonb IS NULL THEN NULL ELSE $7::integer END,
      CASE WHEN $8::jsonb IS NULL THEN NULL ELSE (SELECT username FROM users WHERE id = $7::integer) END,
      CASE WHEN $8::jsonb IS NULL THEN NULL ELSE NOW() END,
      NULLIF($9, ''))
    ON CONFLICT (visit_id) DO UPDATE SET
      doctor_name = EXCLUDED.doctor_name,
      referral_date = EXCLUDED.referral_date,
      referral_type = EXCLUDED.referral_type,
      illness = EXCLUDED.illness,
      duration = EXCLUDED.duration,
      reason = EXCLUDED.reason,
      last_updated_by = EXCLUDED.last_updated_by,
      signature = EXCLUDED.signature,
      -- Preserve attribution when saving existing strokes unchanged.
      signer_id = CASE WHEN referral.signature = EXCLUDED.signature THEN referral.signer_id ELSE EXCLUDED.signer_id END,
      signer_name = CASE WHEN referral.signature = EXCLUDED.signature THEN referral.signer_name ELSE EXCLUDED.signer_name END,
      signed_at = CASE WHEN referral.signature = EXCLUDED.signature THEN referral.signed_at ELSE EXCLUDED.signed_at END,
      last_updated_at = NOW()
    WHERE ${canEditSavedRecords(req.user.role)}
    RETURNING *), updated AS (
      UPDATE consultation SET require_referral = TRUE, last_updated_by = $7, last_updated_at = NOW()
      WHERE visit_id = $1 AND EXISTS (SELECT 1 FROM saved) RETURNING last_updated_at
    -- The consultation's new version too, so the notes form on this device doesn't take its own
    -- referral save for a save elsewhere (utils/recordVersion.js).
    ) SELECT saved.*, (SELECT last_updated_at FROM updated) AS consultation_updated_at FROM saved;
  `;

  try {
    const { rows } = await db.query(query, [
      visit_id,
      dateOrNull(referralDate),
      textOrEmpty(referralType),
      textOrEmpty(illness),
      textOrEmpty(duration),
      textOrEmpty(reason),
      last_updated_by,
      signature == null ? null : JSON.stringify(signature),
      doctorName.trim(),
    ]);

    if (rows.length === 0) {
      return res.status(403).json({ error: 'This account cannot edit saved records.' });
    }

    res.status(200).json(rows[0]);
  } catch (err) {
    console.error("❌ Error upserting referral:", err);
    res.status(500).json({ error: "Internal Server Error" });
  }
});


// Delete the visit's referral and clear its consultation flag atomically.
// Notes/prescription stay intact; repeating a successful deletion is harmless.
router.delete("/referral/:visit_id", authenticateToken, async (req, res) => {
  const visitId = Number(req.params.visit_id);
  if (!Number.isSafeInteger(visitId) || visitId <= 0) return res.status(400).json({ error: "Invalid visit_id" });
  try {
    if (await rejectUnsavableVisit(db, res, visitId)) return;
    const { rows } = await db.query(`
      WITH deleted AS (DELETE FROM referral WHERE visit_id = $1 RETURNING id)
      UPDATE consultation SET require_referral = FALSE, last_updated_by = $2, last_updated_at = NOW()
      WHERE visit_id = $1 RETURNING last_updated_at
    `, [visitId, req.user.id]);
    // The consultation's new version, as for a save; null when there are no notes.
    res.status(200).json({ consultation_updated_at: rows[0]?.last_updated_at ?? null });
  } catch (error) {
    console.error("Referral deletion failed:", error);
    res.status(500).json({ error: "Unable to delete referral" });
  }
});

// GET: what each station saved for a visit, read-only, in one request: the "Earlier stations"
// section on station pages (frontend components/shared/EarlierStations.tsx). Each part is null (or
// [] for prescriptions) when that station saved nothing. Triage is shown on its own (TriageFindings).
router.get("/summary/:visit_id", authenticateToken, async (req, res) => {
  const visitId = toPositiveInt(req.params.visit_id);
  if (!visitId) return res.status(400).json({ error: "Invalid visit_id" });
  try {
    const { rows } = await db.query(`
      SELECT
        (SELECT json_build_object('notes', c.notes, 'condition_categories', c.condition_categories,
                'doctor_names', c.doctor_names, 'updated_at', c.last_updated_at)
           FROM consultation c WHERE c.visit_id = v.id) AS consultation,
        (SELECT json_build_object('referral_type', r.referral_type, 'referral_date', TO_CHAR(r.referral_date, 'YYYY-MM-DD'),
                'illness', r.illness, 'duration', r.duration, 'reason', r.reason, 'doctor_name', r.doctor_name)
           FROM referral r WHERE r.visit_id = v.id ORDER BY r.id DESC LIMIT 1) AS referral,
        (SELECT json_build_object('notes', p.notes,
                'painpoints', (SELECT COUNT(*)::int FROM painpoints pp WHERE pp.physiotherapy_id = p.id),
                'updated_at', p.last_updated_at)
           FROM physiotherapy p WHERE p.visit_id = v.id) AS physiotherapy,
        (SELECT json_build_object('notes', d.notes, 'referral_needed', d.referral_needed, 'updated_at', d.last_updated_at)
           FROM dental d WHERE d.visit_id = v.id) AS dental,
        (SELECT json_build_object(
                'left_without_pinhole', s.left_without_pinhole_new, 'right_without_pinhole', s.right_without_pinhole_new,
                'left_with_pinhole', s.left_with_pinhole_new, 'right_with_pinhole', s.right_with_pinhole_new,
                'left_with_glasses', s.left_with_glasses_new, 'right_with_glasses', s.right_with_glasses_new,
                'diagnosis', s.diagnosis, 'referral', s.referral,
                'date_of_referral', TO_CHAR(s.date_of_referral, 'YYYY-MM-DD'),
                'refer_optician', s.refer_optician, 'notes', s.notes, 'updated_at', s.last_updated_at)
           FROM seva s WHERE s.visit_id = v.id) AS seva,
        (SELECT COALESCE(json_agg(json_build_object('drug_name', x.drug_name, 'quantity', x.quantity, 'unit', x.unit,
                'instructions', x.instructions, 'status', x.status) ORDER BY x.prescribed_at, x.id), '[]'::json)
           FROM prescriptions x WHERE x.visit_id = v.id AND x.status <> 'cancelled') AS prescriptions
      FROM visits v WHERE v.id = $1`, [visitId]);
    if (!rows.length) return res.status(404).json({ error: "Visit not found" });
    res.status(200).json(rows[0]);
  } catch (err) {
    console.error("Error fetching the visit summary:", err);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

module.exports = router;
