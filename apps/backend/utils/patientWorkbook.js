const ExcelJS = require('exceljs');

const dateColumns = new Set(['date_of_birth', 'visit_date', 'referral_date']);
const idColumns = new Set(['patient_id', 'visit_id']);
const decimalColumns = new Set(['height', 'weight', 'bmi', 'temperature']);
const wideColumn = /name|notes|address|history|reason|prescriptions|^(nid|face_id)$/;
const fieldHeaderRow = 2;
const maxRows = 1_048_576;
const maxCellLength = 32_767;

const columnGroups = [
  ['Registration', [
    'patient_id', 'face_id', 'family', 'english_name', 'khmer_name', 'date_of_birth', 'dob_estimated', 'sex',
    'address', 'phone_number', 'nid', 'visit_id', 'visit_date', 'queue_no', 'sticker_colour',
    'height', 'weight', 'bmi', 'below_3rd_percentile', 'bp_systolic', 'bp_diastolic',
    'bp_systolic_2', 'bp_diastolic_2', 'temperature', 'vitals_notes',
    'has_at_risk_card', 'know_of_hef', 'has_hef', 'has_nssf', 'uses_hef_nssf', 'hef_notes',
  ]],
  ['Triage', [
    // The readings and refer_optician are from visits before the eye check moved to Partner NGO.
    'suspected_eye_problems', 'left_without_pinhole', 'left_with_pinhole', 'left_with_glasses',
    'right_without_pinhole', 'right_with_pinhole', 'right_with_glasses', 'refer_optician', 'visual_acuity_notes',
    'complaint_history', 'complaint_red_flags', 'complaint_systems_review', 'drug_allergies',
    'past_history', 'drug_and_treatment', 'family_history', 'social_history', 'history_systems_review',
  ]],
  ['TB screening', ['tb_status', 'tb_red_flags', 'tb_notes']],
  ['Dental', ['dental_notes', 'dental_referral_needed']],
  ['Consultation', [
    'consultation_notes', 'consultation_prescription', 'conditions', 'referral_type', 'referral_date',
    'referral_illness', 'referral_duration', 'referral_reason', 'referral_signed_by',
  ]],
  ['Physiotherapy', ['physiotherapy_notes']],
  ['Partner NGO', [
    'partner_ngo_diagnosis', 'partner_ngo_referral', 'partner_ngo_refer_optician', 'partner_ngo_notes',
    'partner_ngo_left_without_pinhole', 'partner_ngo_left_with_pinhole', 'partner_ngo_left_with_glasses',
    'partner_ngo_right_without_pinhole', 'partner_ngo_right_with_pinhole', 'partner_ngo_right_with_glasses',
  ]],
  ['Pharmacy', ['prescriptions']],
  ['Visit tracking', ['discharged_at', 'auto_discharged', 'reopened_at', 'stations', 'last_updated_at']],
];

class WorkbookLimitError extends Error {}

function decimalCell(value) {
  // PostgreSQL returns NUMERIC as text. Keep exact text when Excel would round it.
  const number = Number(value);
  const significantDigits = value.replace(/[-.]/g, '').replace(/^0+|0+$/g, '').length;
  const magnitude = Math.abs(number);
  if (significantDigits <= 15 && (/^-?0(?:\.0+)?$/.test(value) || (magnitude >= 1e-307 && magnitude < 1e308))) {
    return number;
  }
  return value;
}

function cellValue(key, value) {
  if (value == null) return null;
  if (idColumns.has(key)) return String(value);
  if (typeof value !== 'string') return value;
  // UTC midnight preserves date-only values. Keep dates before Excel's 1900 leap-year quirk as text.
  if (dateColumns.has(key) && /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= '1900-03-01') {
    return new Date(`${value}T00:00:00Z`);
  }
  if (decimalColumns.has(key)) {
    const decimal = decimalCell(value);
    if (typeof decimal === 'number') return decimal;
  }
  if (value.length > maxCellLength) {
    throw new WorkbookLimitError(`A ${key} value exceeds Excel’s cell length limit. Choose CSV to export the full value.`);
  }
  // Escape literal OOXML escape sequences and characters that XML discards or normalizes.
  return value.replace(/_(?=x[\da-f]{4}_)|[\u0000-\u0008\u000b-\u000d\u000e-\u001f\u007f\ufffe\uffff]/gi,
    character => `_x${character.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}_`);
}

async function createPatientWorkbook(rows) {
  if (rows.length > maxRows - fieldHeaderRow) {
    throw new WorkbookLimitError('This export exceeds Excel’s worksheet row limit. Choose CSV to download every row.');
  }
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Visits', { views: [{ state: 'frozen', ySplit: fieldHeaderRow }] });
  const remaining = new Set(Object.keys(rows[0]));
  const groups = columnGroups.map(([title, fields]) => [title, fields.filter(field => remaining.delete(field))]);
  // Keep future reporting fields visible even before a station is assigned here.
  groups.push(['Other visit data', [...remaining]]);
  const populatedGroups = groups.filter(([, fields]) => fields.length > 0);
  const keys = populatedGroups.flatMap(([, fields]) => fields);
  sheet.columns = keys.map(key => ({
    key,
    width: Math.max(16, key.length + 5, wideColumn.test(key) ? 31 : 0),
    ...(dateColumns.has(key) && { style: { numFmt: 'yyyy-mm-dd' } }),
  }));

  let firstColumn = 1;
  for (const [index, [title, fields]] of populatedGroups.entries()) {
    const lastColumn = firstColumn + fields.length - 1;
    if (lastColumn > firstColumn) sheet.mergeCells(1, firstColumn, 1, lastColumn);
    const heading = sheet.getCell(1, firstColumn);
    heading.value = title;
    heading.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    heading.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
    heading.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: index % 2 ? 'FF315789' : 'FF203F68' } };
    firstColumn = lastColumn + 1;
  }
  sheet.getRow(1).height = 22;

  const fieldRow = sheet.getRow(fieldHeaderRow);
  fieldRow.values = keys;
  fieldRow.font = { bold: true };
  sheet.autoFilter = { from: `A${fieldHeaderRow}`, to: { row: rows.length + fieldHeaderRow, column: keys.length } };
  for (const data of rows) {
    const row = sheet.addRow(keys.map(key => cellValue(key, data[key])));
    row.eachCell(cell => {
      if (typeof cell.value === 'string') cell.numFmt = '@';
    });
  }

  return workbook.xlsx.writeBuffer();
}

module.exports = { createPatientWorkbook, WorkbookLimitError, cellValue };
