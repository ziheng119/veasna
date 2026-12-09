const ExcelJS = require('exceljs');

const dateColumns = new Set(['date_of_birth', 'visit_date', 'referral_date']);
const idColumns = new Set(['patient_id', 'visit_id']);
const decimalColumns = new Set(['height', 'weight', 'bmi', 'temperature']);
const wideColumn = /name|notes|address|history|reason|prescriptions|^(nid|face_id)$/;
const maxRows = 1_048_576;
const maxCellLength = 32_767;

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
  if (rows.length >= maxRows) {
    throw new WorkbookLimitError('This export exceeds Excel’s worksheet row limit. Choose CSV to download every row.');
  }
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Visits', { views: [{ state: 'frozen', ySplit: 1 }] });
  const keys = Object.keys(rows[0]);
  sheet.columns = keys.map(key => ({
    key,
    header: key,
    width: Math.max(16, key.length + 5, wideColumn.test(key) ? 31 : 0),
    ...(dateColumns.has(key) && { style: { numFmt: 'yyyy-mm-dd' } }),
  }));
  sheet.getRow(1).font = { bold: true };
  sheet.autoFilter = { from: 'A1', to: { row: rows.length + 1, column: keys.length } };
  for (const data of rows) {
    const row = sheet.addRow(keys.map(key => cellValue(key, data[key])));
    row.eachCell(cell => {
      if (typeof cell.value === 'string') cell.numFmt = '@';
    });
  }

  return workbook.xlsx.writeBuffer();
}

module.exports = { createPatientWorkbook, WorkbookLimitError };
