const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { authenticateToken } = require('./auth');
const { normalizeSnellenFields } = require('../utils/snellen');
const { textOrEmpty } = require('../utils/partialFields');
const { rejectUnsavableVisit } = require('../utils/tb');
const { canEditSavedRecords } = require('../utils/permissions');
const { rejectChangedRecord } = require('../utils/recordVersion');

// The Snellen readings on visual_acuity: taken at Triage until the eye check moved to Partner NGO
// (migration 036). Earlier visits keep them, and the patient record can still correct them.
const ACUITY_READINGS = ['left_with_pinhole', 'left_without_pinhole', 'right_with_pinhole', 'right_without_pinhole', 'left_with_glasses', 'right_with_glasses'];
// The ticks: "Suspected eye problems" (Triage) and "Send to optician" (Triage before 036).
const ACUITY_TICKS = ['suspected_eye_problems', 'refer_optician'];

// UPSERT Visual Acuity: Triage's "Suspected eye problems" and notes. A reading or tick left out of
// the body keeps its saved value (Triage sends no readings), so saving never clears what an earlier
// visit recorded.
router.post('/visual-acuity', authenticateToken, async (req, res) => {
    const { visit_id, notes } = req.body;
    if (!visit_id || !Number.isInteger(Number(visit_id))) {
        return res.status(400).json({ error: 'Valid visit_id is required' });
    }
    if (await rejectUnsavableVisit(db, res, visit_id)) return;
    if (await rejectChangedRecord(db, res, 'visual_acuity', visit_id, req.body.expected_updated_at)) return;
    const sent = ACUITY_READINGS.filter((field) => Object.prototype.hasOwnProperty.call(req.body, field));
    // With glasses is optional: only for patients who brought their glasses. A reading saved in feet
    // (before metres) may be sent back unchanged.
    let savedAcuity = {};
    if (sent.length) {
        try {
            savedAcuity = (await db.query(`SELECT ${sent.join(', ')} FROM visual_acuity WHERE visit_id = $1`, [visit_id])).rows[0] ?? {};
        } catch (err) {
            console.error('Error loading the saved visual acuity:', err);
            return res.status(500).json({ error: 'Internal Server Error' });
        }
    }
    const acuity = normalizeSnellenFields(req.body, sent, savedAcuity);
    if (acuity.error) {
        return res.status(400).json({ error: acuity.error });
    }
    // Each tick is true or false; left out, a saved record keeps its value (a new one is false).
    const ticks = ACUITY_TICKS.map((field) => req.body[field] ?? null);
    const badTick = ACUITY_TICKS.find((field, i) => ticks[i] !== null && typeof ticks[i] !== 'boolean');
    if (badTick) {
        return res.status(400).json({ error: `${badTick} must be true or false` });
    }
    // Parameters: $1 visit, then each reading's value and whether it was sent, then the ticks, notes and user.
    const params = [visit_id];
    const param = (value) => `$${params.push(value)}`;
    const readings = ACUITY_READINGS.map((field) => ({ field, value: param(sent.includes(field) ? acuity.values[field] : null), sent: param(sent.includes(field)) }));
    const tickParams = ACUITY_TICKS.map((field, i) => ({ field, value: param(ticks[i]) }));
    const notesParam = param(textOrEmpty(notes));
    const userParam = param(req.user.id);
    const query = `
        INSERT INTO visual_acuity (visit_id, ${ACUITY_READINGS.join(', ')}, ${ACUITY_TICKS.join(', ')}, notes, last_updated_by)
        VALUES ($1, ${readings.map((r) => r.value).join(', ')}, ${tickParams.map((t) => `COALESCE(${t.value}::boolean, FALSE)`).join(', ')}, ${notesParam}, ${userParam})
        ON CONFLICT (visit_id) DO UPDATE SET
            ${readings.map((r) => `${r.field} = CASE WHEN ${r.sent}::boolean THEN EXCLUDED.${r.field} ELSE visual_acuity.${r.field} END`).join(',\n            ')},
            ${tickParams.map((t) => `${t.field} = COALESCE(${t.value}::boolean, visual_acuity.${t.field})`).join(',\n            ')},
            notes = EXCLUDED.notes,
            last_updated_by = EXCLUDED.last_updated_by,
            last_updated_at = NOW()
        -- Any verified role may update a saved row (utils/permissions.js canEditSavedRecords).
    WHERE ${canEditSavedRecords(req.user.role)}
    RETURNING *;
    `;
    try {
        const { rows } = await db.query(query, params);
        if (!rows.length) return res.status(403).json({ error: 'This account cannot edit saved records.' });
        res.status(200).json(rows[0]);
    } catch (err) {
        console.error('Error upserting visual acuity:', err);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

// UPSERT Presenting Complaint
router.post('/presenting-complaint', authenticateToken, async (req, res) => {
    const { visit_id, history, red_flags, systems_review, drug_allergies } = req.body;
    if (!visit_id || !Number.isInteger(Number(visit_id))) {
        return res.status(400).json({ error: 'Valid visit_id is required' });
    }
    if (await rejectUnsavableVisit(db, res, visit_id)) return;
    if (await rejectChangedRecord(db, res, 'presenting_complaint', visit_id, req.body.expected_updated_at)) return;
    const last_updated_by = req.user.id;
    const query = `
        INSERT INTO presenting_complaint (visit_id, history, red_flags, systems_review, drug_allergies, last_updated_by)
        VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (visit_id) DO UPDATE SET
            history = EXCLUDED.history, red_flags = EXCLUDED.red_flags, systems_review = EXCLUDED.systems_review, 
            drug_allergies = EXCLUDED.drug_allergies, last_updated_by = EXCLUDED.last_updated_by, last_updated_at = NOW()
        WHERE ${canEditSavedRecords(req.user.role)}
    RETURNING *;
    `;
    try {
        const { rows } = await db.query(query, [visit_id, ...[history, red_flags, systems_review, drug_allergies].map(textOrEmpty), last_updated_by]);
        if (!rows.length) return res.status(403).json({ error: 'This account cannot edit saved records.' });
        res.status(200).json(rows[0]);
    } catch (err) {
        console.error('Error upserting presenting complaint:', err);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

// UPSERT Medical History
router.post('/history', authenticateToken, async (req, res) => {
    const { visit_id, past, drug_and_treatment, family, social, systems_review } = req.body;
    if (!visit_id || !Number.isInteger(Number(visit_id))) {
        return res.status(400).json({ error: 'Valid visit_id is required' });
    }
    if (await rejectUnsavableVisit(db, res, visit_id)) return;
    if (await rejectChangedRecord(db, res, 'history', visit_id, req.body.expected_updated_at)) return;
    const last_updated_by = req.user.id;
    const query = `
        INSERT INTO history (visit_id, past, drug_and_treatment, family, social, systems_review, last_updated_by)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        ON CONFLICT (visit_id) DO UPDATE SET
            past = EXCLUDED.past, drug_and_treatment = EXCLUDED.drug_and_treatment, family = EXCLUDED.family, social = EXCLUDED.social,
            systems_review = EXCLUDED.systems_review, last_updated_by = EXCLUDED.last_updated_by, last_updated_at = NOW()
        WHERE ${canEditSavedRecords(req.user.role)}
    RETURNING *;
    `;
    try {
        const { rows } = await db.query(query, [visit_id, ...[past, drug_and_treatment, family, social, systems_review].map(textOrEmpty), last_updated_by]);
        if (!rows.length) return res.status(403).json({ error: 'This account cannot edit saved records.' });
        res.status(200).json(rows[0]);
    } catch (err) {
        console.error('Error upserting history:', err);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

module.exports = router;