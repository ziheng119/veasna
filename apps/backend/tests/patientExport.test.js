const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const ExcelJS = require('exceljs');
const { currentVisitDate } = require('../utils/queueNumber');

jest.mock('../config/db', () => ({ query: jest.fn() }));
const db = require('../config/db');
const { authorizeApi } = require('../middleware/authorizeApi');
const exportRoutes = require('../routes/export');

const app = express();
app.use('/api', authorizeApi);
app.use('/api/export', exportRoutes);

const path = '/api/export/patients';
const excelPath = `${path}?format=xlsx`;
const sample = {
  patient_id: 42, visit_id: 10, face_id: '000ABC', phone_number: '012345678',
  nid: '000987654321098765432', queue_no: '007', english_name: 'Test Patient', khmer_name: 'អ្នកជំងឺ',
  date_of_birth: '2000-02-29', visit_date: '2025-10-09', referral_date: null,
  discharged_at: '2025-10-09 08:15', height: '154.25', bmi: '20.1234567890123456789',
  temperature: '0.000', auto_discharged: false, vitals_notes: '  =1+1\r\nNote <&> "ខ្មែរ" _x0041_\u000b  ',
  left_with_glasses: '20/20', drug_allergies: 'None recorded', tb_notes: 'Reviewed',
  dental_notes: 'Exam', dental_referral_needed: false, conditions: 'General',
  physiotherapy_notes: 'Assessment', partner_ngo_diagnosis: 'Eye exam',
  prescriptions: 'Example x 1 (dispensed)', future_field: 'New reporting value',
};
const accounts = {
  1: { id: 1, role: 'admin', is_active: true },
  2: { id: 2, role: 'user', is_active: true, screening_date: currentVisitDate(), permissions: ['print', 'view_past'] },
  3: { id: 3, role: 'user', is_active: true, permissions: ['view_today'] },
};

function download(account, url) {
  const token = jwt.sign({ id: account }, process.env.JWT_SECRET);
  return request(app).get(url).set('Authorization', `Bearer ${token}`);
}

function binary(response, done) {
  const chunks = [];
  response.on('data', chunk => chunks.push(chunk));
  response.on('end', () => done(null, Buffer.concat(chunks)));
  response.on('error', done);
}

async function readSheet(response) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(response.body);
  return workbook.getWorksheet('Visits');
}

let originalSecret;
beforeAll(() => {
  originalSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'patient-export-test';
});
afterAll(() => {
  if (originalSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalSecret;
});
beforeEach(() => {
  db.query.mockReset();
  db.query.mockImplementation(async (sql, [parameter]) => {
    if (sql.includes('FROM users')) return { rows: [accounts[parameter]] };
    const today = { ...sample, visit_id: 11, visit_date: currentVisitDate() };
    return { rows: parameter === null ? [sample, today] : [today] };
  });
});

test('Excel groups the reporting columns and preserves their values and cell types', async () => {
  const json = await download(1, path).expect(200);
  expect(json.body[0]).toEqual(sample);
  expect(Object.keys(json.body[0])).toEqual(Object.keys(sample));
  const response = await download(1, excelPath).buffer(true).parse(binary)
    .expect(200)
    .expect('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    .expect('Cache-Control', 'no-store')
    .expect('Content-Disposition', /attachment; filename="veasna-all-patients-\d{4}-\d{2}-\d{2}\.xlsx"/);
  expect(db.query.mock.calls[3]).toEqual(db.query.mock.calls[1]);

  const sheet = await readSheet(response);
  const columns = sheet.getRow(2).values.slice(1);
  const cell = (key, row = 3) => sheet.getCell(row, columns.indexOf(key) + 1);
  const value = (key, row) => cell(key, row).value;
  expect([...columns].sort()).toEqual(Object.keys(sample).sort());
  expect(sheet.rowCount).toBe(4);
  expect(sheet.views[0]).toMatchObject({ state: 'frozen', ySplit: 2 });
  expect(sheet.autoFilter).toBe(`A2:${sheet.getCell(4, columns.length).address}`);
  expect(cell('vitals_notes', 1).master.address).toBe('A1');
  expect(cell('drug_allergies', 1).master.address).toBe(cell('left_with_glasses', 1).address);
  expect(cell('dental_referral_needed', 1).master.address).toBe(cell('dental_notes', 1).address);
  expect(cell('referral_date', 1).master.address).toBe(cell('conditions', 1).address);
  for (const [key, heading] of Object.entries({
    patient_id: 'Registration', left_with_glasses: 'Triage', tb_notes: 'TB screening', dental_notes: 'Dental',
    conditions: 'Consultation', physiotherapy_notes: 'Physiotherapy', partner_ngo_diagnosis: 'Partner NGO',
    prescriptions: 'Pharmacy', discharged_at: 'Visit tracking', future_field: 'Other visit data',
  })) {
    expect(cell(key, 1).value).toBe(heading);
  }
  expect(value('future_field')).toBe(sample.future_field);
  expect(value('patient_id')).toBe('42');
  expect([value('visit_id'), value('visit_id', 4)]).toEqual(['10', '11']);
  for (const key of ['phone_number', 'nid', 'face_id', 'queue_no', 'khmer_name', 'vitals_notes', 'discharged_at', 'bmi']) {
    expect(value(key)).toBe(sample[key]);
    expect(cell(key).numFmt).toBe('@');
  }
  expect(value('date_of_birth')).toEqual(new Date('2000-02-29T00:00:00Z'));
  expect(value('visit_date')).toEqual(new Date('2025-10-09T00:00:00Z'));
  expect(value('referral_date')).toBeNull();
  expect(value('height')).toBe(154.25);
  expect(value('temperature')).toBe(0);
  expect(value('auto_discharged')).toBe(false);
});

test('download permission and visit scope apply to the Excel route', async () => {
  await request(app).get(excelPath).expect(401);
  await download(3, excelPath).expect(403);
  const response = await download(2, `${excelPath}&visit_date=2025-10-09`).buffer(true).parse(binary).expect(200);
  expect(db.query.mock.calls.at(-1)[1]).toEqual([currentVisitDate()]);
  const sheet = await readSheet(response);
  expect(sheet.rowCount).toBe(3);
  expect(sheet.getCell(3, sheet.getRow(2).values.indexOf('visit_id')).value).toBe('11');
});

test('empty exports have a clear response and Excel limits do not silently truncate text', async () => {
  db.query.mockResolvedValueOnce({ rows: [accounts[1]] }).mockResolvedValueOnce({ rows: [] });
  await download(1, excelPath).expect(204).expect('Cache-Control', 'no-store');

  const longNote = 'x'.repeat(32_768);
  db.query.mockResolvedValueOnce({ rows: [accounts[1]] })
    .mockResolvedValueOnce({ rows: [{ ...sample, vitals_notes: longNote }] });
  const error = await download(1, excelPath).expect(422);
  expect(error.body.error).toMatch(/Choose CSV/);
  db.query.mockResolvedValueOnce({ rows: [accounts[1]] })
    .mockResolvedValueOnce({ rows: [{ ...sample, vitals_notes: longNote }] });
  expect((await download(1, path).expect(200)).body[0].vitals_notes).toBe(longNote);
});
