// utils/pharmacyWorkbook.js
// The pharmacy stock as an Excel workbook (GET /api/export/pharmacy): one row per drug, A to Z.
const ExcelJS = require('exceljs');
const { cellValue } = require('./patientWorkbook');

// [row key, heading, width, number format]
const COLUMNS = [
  ['drug_name', 'Drug', 42],
  ['unit', 'Unit', 11],
  ['stock_count', 'On the shelf', 13, '0'],
  ['reserved_count', 'Reserved for pending prescriptions', 20, '0'],
  ['available_count', 'Available', 12, '0'],
  ['total_stock_level', 'Total stock level', 15, '0'],
  ['available_fraction', 'Available as % of total stock level', 20, '0%'],
  ['stock_status', 'Stock status', 15],
  ['last_updated_at', 'Last updated', 18],
  ['last_updated_by', 'Last updated by', 18],
];

/**
 * rows: drugs with drug_name, unit, stock_count, reserved_count, available_count,
 * total_stock_level, stock_status, last_updated_at ('YYYY-MM-DD HH24:MI') and last_updated_by
 * (a username). Returns the .xlsx file as a Buffer.
 */
async function createPharmacyWorkbook(rows) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Stock', { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = COLUMNS.map(([key, header, width, numFmt]) => ({ key, header, width, ...(numFmt && { style: { numFmt } }) }));
  const heading = sheet.getRow(1);
  heading.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  heading.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF203F68' } };
  heading.alignment = { vertical: 'middle', wrapText: true };
  heading.height = 32;
  sheet.autoFilter = { from: 'A1', to: { row: rows.length + 1, column: COLUMNS.length } };

  for (const drug of rows) {
    const level = drug.total_stock_level;
    // Available stock against the total stock level, as on the Inventory badge; blank without a level.
    const values = { ...drug, available_fraction: level ? Math.max(drug.available_count, 0) / level : null };
    const row = sheet.addRow(COLUMNS.map(([key]) => cellValue(key, values[key])));
    row.eachCell(cell => {
      if (typeof cell.value === 'string') cell.numFmt = '@';
    });
  }
  return workbook.xlsx.writeBuffer();
}

module.exports = { createPharmacyWorkbook };
