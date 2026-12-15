const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const ExcelJS = require('exceljs');

jest.mock('../config/db', () => ({ query: jest.fn() }));
jest.mock('../utils/ensureSchema', () => ({ ensureDrugUnits: jest.fn().mockResolvedValue() }));
const db = require('../config/db');
const { authorizeApi } = require('../middleware/authorizeApi');
const exportRoutes = require('../routes/export');

const app = express();
app.use('/api', authorizeApi);
app.use('/api/export', exportRoutes);

const path = '/api/export/pharmacy';
const drugs = [
  { drug_name: 'Amlodipine 5mg', unit: 'pills', stock_count: 140, reserved_count: 20, available_count: 120,
    total_stock_level: 500, stock_status: 'Low', last_updated_at: '2026-12-14 10:05', last_updated_by: 'admin' },
  { drug_name: '=Old cough syrup _x0041_', unit: null, stock_count: 0, reserved_count: 0, available_count: 0,
    total_stock_level: null, stock_status: 'Out of stock', last_updated_at: '2026-12-01 08:00', last_updated_by: null },
];
const accounts = {
  1: { id: 1, role: 'admin', is_active: true },
  2: { id: 2, role: 'user', is_active: true, permissions: ['pharmacy'] },
};

const download = (account) => request(app).get(path)
  .set('Authorization', `Bearer ${jwt.sign({ id: account }, process.env.JWT_SECRET)}`);
function binary(response, done) {
  const chunks = [];
  response.on('data', chunk => chunks.push(chunk));
  response.on('end', () => done(null, Buffer.concat(chunks)));
  response.on('error', done);
}

let originalSecret;
beforeAll(() => { originalSecret = process.env.JWT_SECRET; process.env.JWT_SECRET = 'pharmacy-export-test'; });
afterAll(() => {
  if (originalSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalSecret;
});
beforeEach(() => {
  db.query.mockReset();
  db.query.mockImplementation(async (sql, params) => (sql.includes('FROM users WHERE id=$1')
    ? { rows: [accounts[params[0]]] } : { rows: drugs }));
});

test('the workbook lists every drug with its counts, level and stock status', async () => {
  const response = await download(1).buffer(true).parse(binary)
    .expect(200)
    .expect('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    .expect('Cache-Control', 'no-store')
    .expect('Content-Disposition', /attachment; filename="veasna-pharmacy-stock-\d{4}-\d{2}-\d{2}\.xlsx"/);
  // Reserved and status come from the same rules as the Pharmacy page.
  const sql = db.query.mock.calls.at(-1)[0];
  expect(sql).toMatch(/status = 'pending'/);
  expect(sql).toMatch(/'Out of stock'.*'Low'.*'Medium'.*'In stock'/s);

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(response.body);
  const sheet = workbook.getWorksheet('Stock');
  expect(sheet.getRow(1).values.slice(1)).toEqual(['Drug', 'Unit', 'On the shelf', 'Reserved for pending prescriptions',
    'Available', 'Total stock level', 'Available as % of total stock level', 'Stock status', 'Last updated', 'Last updated by']);
  expect(sheet.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 });
  expect(sheet.autoFilter).toBe('A1:J3');
  expect(sheet.getRow(2).values.slice(1)).toEqual(['Amlodipine 5mg', 'pills', 140, 20, 120, 500, 0.24, 'Low', '2026-12-14 10:05', 'admin']);
  expect(sheet.getCell('G2').numFmt).toBe('0%');
  // Text stays text (a leading = is not a formula; Excel escape codes are kept as typed).
  expect(sheet.getCell('A3').value).toBe(drugs[1].drug_name);
  expect(sheet.getCell('A3').numFmt).toBe('@');
  // No unit, level or last editor: blank.
  expect([sheet.getCell('B3').value, sheet.getCell('G3').value, sheet.getCell('J3').value]).toEqual([null, null, null]);
  expect(sheet.getCell('H3').value).toBe('Out of stock');
});

test('downloading the stock needs the print permission, and an empty pharmacy says so', async () => {
  await request(app).get(path).expect(401);
  await download(2).expect(403);
  db.query.mockImplementation(async (sql, params) => (sql.includes('FROM users WHERE id=$1')
    ? { rows: [accounts[params[0]]] } : { rows: [] }));
  await download(1).expect(204).expect('Cache-Control', 'no-store');
});

test('a database failure gives a clear error', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  db.query.mockImplementation(async (sql, params) => {
    if (sql.includes('FROM users WHERE id=$1')) return { rows: [accounts[params[0]]] };
    throw new Error('connection lost');
  });
  const response = await download(1).expect(500);
  expect(response.body.error).toMatch(/pharmacy stock/);
  log.mockRestore();
});
