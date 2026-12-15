// routes/export.js
// GET /api/export/patients - patient reporting rows for CSV, or a workbook with ?format=xlsx.
// GET /api/export/pharmacy - the pharmacy stock as a workbook.
// The print permission and visit date scope are enforced by authorizeApi.
const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { authenticateToken } = require('./auth');
const { visitOnDaySql } = require('../utils/dayScope');
const { currentVisitDate } = require('../utils/queueNumber');
const { createPatientWorkbook, WorkbookLimitError } = require('../utils/patientWorkbook');
const { routeOrderSql } = require('../utils/stationRoute');
const { createPharmacyWorkbook } = require('../utils/pharmacyWorkbook');
const { RESERVED_SQL } = require('../utils/pharmacyStock');
const { stockBandSql } = require('../utils/drugUnits');
const { ensureDrugUnits } = require('../utils/ensureSchema');

router.get('/patients', authenticateToken, async (req, res) => {
  const { rows } = await db.query(`
    SELECT
      p.id AS patient_id, p.face_id, p.family,
      p.english_name, p.khmer_name, TO_CHAR(p.date_of_birth, 'YYYY-MM-DD') AS date_of_birth,
      -- yes: date_of_birth is 1 Jan of the year worked out from an age.
      CASE WHEN p.date_of_birth_estimated THEN 'yes' ELSE 'no' END AS dob_estimated, p.sex,
      p.address, p.phone_number, p.nid,
      v.id AS visit_id, TO_CHAR(v.visit_date, 'YYYY-MM-DD') AS visit_date, v.queue_no,
      v.sticker_colour,
      TO_CHAR(v.completed_at, 'YYYY-MM-DD HH24:MI') AS discharged_at, v.auto_discharged,
      TO_CHAR(v.reopened_at, 'YYYY-MM-DD HH24:MI') AS reopened_at,
      (SELECT string_agg(s.station, ' > ' ORDER BY ${routeOrderSql('s.')}) FROM visit_stations s WHERE s.visit_id = v.id) AS stations,
      vt.height, vt.weight, vt.bmi, vt.below_3rd_percentile, vt.bp_systolic, vt.bp_diastolic,
      vt.bp_systolic_2, vt.bp_diastolic_2, vt.temperature,
      vt.notes AS vitals_notes,
      h.has_at_risk_card, h.know_of_hef, h.has_hef, h.has_nssf, h.uses_hef_nssf, h.notes AS hef_notes,
      va.suspected_eye_problems,
      -- Readings taken at Triage before the eye check moved to Partner NGO (migration 036).
      va.left_without_pinhole, va.left_with_pinhole, va.left_with_glasses,
      va.right_without_pinhole, va.right_with_pinhole, va.right_with_glasses,
      va.refer_optician, va.notes AS visual_acuity_notes,
      pc.history AS complaint_history, pc.red_flags AS complaint_red_flags,
      pc.systems_review AS complaint_systems_review, pc.drug_allergies,
      hist.past AS past_history, hist.drug_and_treatment, hist.family AS family_history,
      hist.social AS social_history, hist.systems_review AS history_systems_review,
      tb.status AS tb_status, array_to_string(tb.red_flags, '; ') AS tb_red_flags, tb.flag_notes AS tb_notes,
      c.notes AS consultation_notes, c.prescription AS consultation_prescription,
      array_to_string(c.condition_categories, '; ') AS conditions,
      r.referral_type, TO_CHAR(r.referral_date, 'YYYY-MM-DD') AS referral_date, r.illness AS referral_illness,
      r.duration AS referral_duration, r.reason AS referral_reason, r.signer_name AS referral_signed_by,
      pt.notes AS physiotherapy_notes,
      d.notes AS dental_notes, d.referral_needed AS dental_referral_needed,
      s.diagnosis AS partner_ngo_diagnosis, s.referral AS partner_ngo_referral,
      s.refer_optician AS partner_ngo_refer_optician, s.notes AS partner_ngo_notes,
      s.left_without_pinhole_new AS partner_ngo_left_without_pinhole, s.left_with_pinhole_new AS partner_ngo_left_with_pinhole,
      s.left_with_glasses_new AS partner_ngo_left_with_glasses,
      s.right_without_pinhole_new AS partner_ngo_right_without_pinhole, s.right_with_pinhole_new AS partner_ngo_right_with_pinhole,
      s.right_with_glasses_new AS partner_ngo_right_with_glasses,
      (SELECT string_agg(pr.drug_name || ' x' || pr.quantity || COALESCE(' ' || CASE WHEN pr.quantity = 1 THEN rtrim(pr.unit, 's') ELSE pr.unit END, '') || ' (' || pr.status || ')', '; ' ORDER BY pr.id)
         FROM prescriptions pr WHERE pr.visit_id = v.id) AS prescriptions,
      TO_CHAR(GREATEST(p.last_updated_at, v.last_updated_at), 'YYYY-MM-DD HH24:MI') AS last_updated_at
    FROM patients p
    LEFT JOIN visits v ON v.patient_id = p.id
    LEFT JOIN vitals vt ON vt.visit_id = v.id
    LEFT JOIN hef h ON h.visit_id = v.id
    LEFT JOIN visual_acuity va ON va.visit_id = v.id
    LEFT JOIN presenting_complaint pc ON pc.visit_id = v.id
    LEFT JOIN history hist ON hist.visit_id = v.id
    LEFT JOIN tb_screening tb ON tb.visit_id = v.id
    LEFT JOIN consultation c ON c.visit_id = v.id
    LEFT JOIN referral r ON r.visit_id = v.id
    LEFT JOIN physiotherapy pt ON pt.visit_id = v.id
    LEFT JOIN dental d ON d.visit_id = v.id
    LEFT JOIN seva s ON s.visit_id = v.id
    WHERE ${visitOnDaySql('v.visit_date', '$1')}
    ORDER BY p.english_name, p.id, v.visit_date, v.id
  `, [req.user.visit_scope_date ?? null]);
  res.setHeader('Cache-Control', 'no-store');
  if (req.query.format !== 'xlsx') return res.json(rows);
  if (!rows.length) return res.status(204).end();

  let workbook;
  try {
    workbook = await createPatientWorkbook(rows);
  } catch (error) {
    if (!(error instanceof WorkbookLimitError)) throw error;
    return res.status(422).json({ error: error.message });
  }
  return res.attachment(`veasna-all-patients-${currentVisitDate()}.xlsx`).send(workbook);
});

// Every drug, A to Z, with what pending prescriptions reserve and the stock status shown on the
// Inventory badge (bands on available stock against the total stock level, utils/drugUnits.js).
router.get('/pharmacy', authenticateToken, async (req, res) => {
  try {
    // The stock columns the Pharmacy page adds on first use, so a new host can export straight away.
    await ensureDrugUnits();
    const band = stockBandSql('d.available_count', 'd.total_stock_level');
    const { rows } = await db.query(`
      SELECT d.drug_name, d.unit, d.stock_count, d.reserved_count, d.available_count, d.total_stock_level,
        CASE WHEN ${band.out} THEN 'Out of stock' WHEN ${band.low} THEN 'Low'
             WHEN ${band.medium} THEN 'Medium' ELSE 'In stock' END AS stock_status,
        TO_CHAR(d.last_updated_at, 'YYYY-MM-DD HH24:MI') AS last_updated_at, u.username AS last_updated_by
      FROM (SELECT p.*, ${RESERVED_SQL} AS reserved_count, p.stock_count - ${RESERVED_SQL} AS available_count
            FROM pharmacy p) d
      LEFT JOIN users u ON u.id = d.last_updated_by
      ORDER BY d.drug_name ASC, d.id ASC
    `);
    res.setHeader('Cache-Control', 'no-store');
    if (!rows.length) return res.status(204).end();
    const workbook = await createPharmacyWorkbook(rows);
    return res.attachment(`veasna-pharmacy-stock-${currentVisitDate()}.xlsx`).send(workbook);
  } catch (error) {
    console.error('Pharmacy stock export failed:', error);
    return res.status(500).json({ error: 'Unable to export the pharmacy stock. Please try again.' });
  }
});

module.exports = router;
