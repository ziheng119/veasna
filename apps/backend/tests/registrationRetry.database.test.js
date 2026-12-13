// Registrations that are safe to send again (routes/visits.js, migration 024): a request repeated
// with the same request_id is saved once, and a returning patient already in today's queue is not
// queued a second time. Also the NSSF answers registration saves beside the patient. Real PostgreSQL temp tables: run with RUN_DB_TESTS=1 and
// apps/backend/.env.
const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
jest.mock('../config/db', () => ({ query: jest.fn(), pool: { connect: jest.fn() } }));
const db = require('../config/db');
const { localDate } = require('../utils/validation');

const VITALS = { height: 160, weight: 50, bmi: 19.5, bp_systolic: 110, bp_diastolic: 70, temperature: 37, below_3rd_percentile: false };

(process.env.RUN_DB_TESTS === '1' ? describe : describe.skip)('registering again after a lost answer', () => {
  const secret = 'registration-retry-test';
  let client, app, previousSecret;
  const today = localDate();
  const register = (patientInfo, extra = {}) => request(app).post('/api/visits')
    .set('Authorization', `Bearer ${jwt.sign({ id: 1, role: 'user' }, secret)}`)
    .send({ patientInfo, vitals: VITALS, hef: {}, ...extra });
  const count = async table => Number((await client.query(`SELECT COUNT(*) FROM ${table}`)).rows[0].count);

  beforeAll(async () => {
    require('dotenv').config({ path: path.join(__dirname, '../.env') });
    previousSecret = process.env.JWT_SECRET; process.env.JWT_SECRET = secret;
    client = new Client({ host: process.env.DB_HOST, port: process.env.DB_PORT, database: process.env.DB_NAME,
      user: process.env.DB_USER, password: process.env.DB_PASSWORD, connectionTimeoutMillis: 3000 });
    await client.connect();
    await client.query(`SET search_path TO pg_temp;
      CREATE TEMP TABLE users (id INT PRIMARY KEY);
      INSERT INTO users VALUES (1);
      CREATE TEMP TABLE patients (id SERIAL PRIMARY KEY, english_name TEXT, khmer_name TEXT, date_of_birth DATE,
        sex TEXT, address TEXT, phone_number TEXT, nid TEXT, family TEXT, last_updated_by INT REFERENCES users(id),
        last_updated_at TIMESTAMP DEFAULT NOW());
      INSERT INTO patients (id, english_name, sex, last_updated_by) VALUES (500, 'Returning Rith', 'M', 1);
      CREATE TEMP TABLE visits (id SERIAL PRIMARY KEY, patient_id INT REFERENCES patients(id), queue_no TEXT,
        visit_date DATE, sticker_colour TEXT, completed_at TIMESTAMP, last_updated_by INT, created_at TIMESTAMP DEFAULT NOW(), with_family_at TEXT, with_family_since TIMESTAMP);
      CREATE TEMP TABLE visit_stations (id SERIAL PRIMARY KEY, visit_id INT, station TEXT, position INT, entered_at TIMESTAMP,
        completed_at TIMESTAMP, family_ready_at TIMESTAMP, last_updated_by INT, last_updated_at TIMESTAMP DEFAULT NOW());
      CREATE TEMP TABLE tb_screening (visit_id INT PRIMARY KEY, status TEXT);
      CREATE TEMP TABLE vitals (visit_id INT, height NUMERIC, weight NUMERIC, bmi NUMERIC, below_3rd_percentile BOOLEAN,
        bp_systolic INT, bp_diastolic INT, temperature NUMERIC, notes TEXT, last_updated_by INT);
      CREATE TEMP TABLE hef (visit_id INT, know_of_hef BOOLEAN, has_hef BOOLEAN, notes TEXT, last_updated_by INT);`);
    // The NSSF columns come from their migration, run twice to show it is safe to repeat.
    await client.query(fs.readFileSync(path.join(__dirname, '../migrations/029_nssf.sql'), 'utf8'));
    await client.query(fs.readFileSync(path.join(__dirname, '../migrations/029_nssf.sql'), 'utf8'));
    await client.query(fs.readFileSync(path.join(__dirname, '../migrations/040_at_risk_card.sql'), 'utf8'));
    await client.query(fs.readFileSync(path.join(__dirname, '../migrations/040_at_risk_card.sql'), 'utf8'));
    await client.query(fs.readFileSync(path.join(__dirname, '../migrations/042_second_bp_reading.sql'), 'utf8'));
    await client.query(fs.readFileSync(path.join(__dirname, '../migrations/042_second_bp_reading.sql'), 'utf8'));
    await client.query(fs.readFileSync(path.join(__dirname, '../migrations/043_estimated_date_of_birth.sql'), 'utf8'));
    await client.query(fs.readFileSync(path.join(__dirname, '../migrations/043_estimated_date_of_birth.sql'), 'utf8'));
    // The migration itself, so the column and unique index are the ones the host gets.
    await client.query(fs.readFileSync(path.join(__dirname, '../migrations/024_registration_request_id.sql'), 'utf8'));
    await client.query(fs.readFileSync(path.join(__dirname, '../migrations/024_registration_request_id.sql'), 'utf8'));
    db.query.mockImplementation((...args) => client.query(...args));
    db.pool.connect.mockResolvedValue({ query: (...args) => client.query(...args), release() {} });
    app = express(); app.use(express.json());
    app.use('/api/visits', require('../routes/visits'));
  });
  afterAll(async () => {
    if (client) await client.end();
    if (previousSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previousSecret;
  });

  test('a new patient sent twice with one request id is registered once, with the same number', async () => {
    const first = await register({ english_name: 'Sokha New', sex: 'F', age: '30' }, { request_id: 'reg-0001-abcd' });
    expect(first.status).toBe(201);
    const again = await register({ english_name: 'Sokha New', sex: 'F', age: '30' }, { request_id: 'reg-0001-abcd' });
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ repeated: true, visit_id: first.body.visit_id, patient_id: first.body.patient_id,
      queue_no: first.body.queue_no, current_station: 'triage', english_name: 'Sokha New', sex: 'F', age: '30' });
    expect(await count("patients WHERE english_name = 'Sokha New'")).toBe(1);
    expect(await count('visits')).toBe(1);
    expect(await count('vitals')).toBe(1);
  });

  test('a different request id registers a different patient, and without one it still works', async () => {
    const other = await register({ english_name: 'Dara Other', sex: 'M' }, { request_id: 'reg-0002-abcd' });
    const none = await register({ english_name: 'Vanna NoId', sex: 'F' });
    expect([other.status, none.status]).toEqual([201, 201]);
    expect(new Set([other.body.queue_no, none.body.queue_no]).size).toBe(2);
  });

  test("a returning patient already in today's queue is refused with their number; once finished they can return", async () => {
    const first = await register({ id: 500 }, { request_id: 'reg-0500-first' });
    expect(first.status).toBe(201);
    const twice = await register({ id: 500 }, { request_id: 'reg-0500-other-desk' });
    expect(twice.status).toBe(409);
    expect(twice.body).toMatchObject({ visit_id: first.body.visit_id, queue_no: first.body.queue_no });
    expect(twice.body.error).toBe(`This patient is already in today's queue as number ${first.body.queue_no}.`);
    // The same request sent again is still answered with the first registration, not refused.
    expect((await register({ id: 500 }, { request_id: 'reg-0500-first' })).status).toBe(200);
    await client.query('UPDATE visits SET completed_at = NOW() WHERE id = $1', [first.body.visit_id]);
    expect((await register({ id: 500 }, { request_id: 'reg-0500-later' })).status).toBe(201);
    // An open visit from an earlier day doesn't block today's.
    await client.query(`UPDATE visits SET visit_date = DATE '${today}' - 1 WHERE patient_id = 500 AND completed_at IS NULL`);
    expect((await register({ id: 500 })).status).toBe(201);
  });

  test('a malformed request id is refused before anything is saved', async () => {
    const before = await count('visits');
    for (const request_id of ['short', 'has spaces in it', 42, 'x'.repeat(65)]) {
      const res = await register({ english_name: 'Bad Id', sex: 'F' }, { request_id });
      expect(res.status).toBe(400);
    }
    expect(await count('visits')).toBe(before);
  });

  describe('NSSF answers', () => {
    const answers = async visitId => (await client.query(
      'SELECT has_nssf, uses_hef_nssf FROM hef WHERE visit_id = $1', [visitId])).rows[0];

    test('yes and no are saved; left out (an older app) they are saved as not asked', async () => {
      const asked = await register({ english_name: 'Nssf Yes', sex: 'F' }, { hef: { has_nssf: 'yes', uses_hef_nssf: 'no' } });
      expect(await answers(asked.body.visit_id)).toEqual({ has_nssf: true, uses_hef_nssf: false });
      const older = await register({ english_name: 'Nssf Old', sex: 'F' });
      expect(await answers(older.body.visit_id)).toEqual({ has_nssf: null, uses_hef_nssf: null });
    });

    test('any other answer is refused', async () => {
      const res = await register({ english_name: 'Nssf Bad', sex: 'F' }, { hef: { has_nssf: true } });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("hef.has_nssf must be 'yes' or 'no'.");
    });
  });

  describe('at-risk card answer', () => {
    const answers = async visitId => (await client.query(
      'SELECT has_at_risk_card, know_of_hef FROM hef WHERE visit_id = $1', [visitId])).rows[0];

    test('is saved; "knows about HEF" is no longer asked, and an older app still saves it', async () => {
      const asked = await register({ english_name: 'At Risk', sex: 'F' }, { hef: { has_at_risk_card: 'yes' } });
      expect(asked.status).toBe(201);
      expect(await answers(asked.body.visit_id)).toEqual({ has_at_risk_card: true, know_of_hef: null });
      const older = await register({ english_name: 'Older App', sex: 'F' }, { hef: { know_of_hef: 'no' } });
      expect(await answers(older.body.visit_id)).toEqual({ has_at_risk_card: null, know_of_hef: false });
      const bad = await register({ english_name: 'Bad Card', sex: 'F' }, { hef: { has_at_risk_card: true } });
      expect(bad.status).toBe(400);
      expect(bad.body.error).toBe("hef.has_at_risk_card must be 'yes' or 'no'.");
    });
  });

  describe('an age when the date of birth is unknown', () => {
    const year = Number(require('../utils/validation').localDate().slice(0, 4));
    const birth = async patientId => (await client.query(
      "SELECT TO_CHAR(date_of_birth, 'YYYY-MM-DD') AS date_of_birth, date_of_birth_estimated FROM patients WHERE id = $1", [patientId])).rows[0];
    const finish = visitId => client.query('UPDATE visits SET completed_at = NOW() WHERE id = $1', [visitId]);

    test('a new patient with only an age gets 1 January of their birth year, estimated', async () => {
      const res = await register({ english_name: 'Age Only', sex: 'F', date_of_birth: '', age: '45' });
      expect(res.status).toBe(201);
      expect(await birth(res.body.patient_id)).toEqual({ date_of_birth: `${year - 45}-01-01`, date_of_birth_estimated: true });
      const neither = await register({ english_name: 'No Age', sex: 'M' });
      expect(await birth(neither.body.patient_id)).toEqual({ date_of_birth: null, date_of_birth_estimated: false });
      expect((await register({ english_name: 'Bad Age', sex: 'M', age: '200' })).status).toBe(400);
    });

    test("a returning patient's age replaces only a missing or estimated date, never a real one", async () => {
      await client.query(`INSERT INTO patients (id, english_name, sex, last_updated_by) VALUES (600, 'Comes Back', 'F', 1)`);
      const again = async (patientInfo) => {
        const res = await register({ id: 600, ...patientInfo });
        expect(res.status).toBe(201);
        await finish(res.body.visit_id);
        return birth(600);
      };
      expect(await again({ age: '30' })).toEqual({ date_of_birth: `${year - 30}-01-01`, date_of_birth_estimated: true });
      expect(await again({ age: '31' })).toEqual({ date_of_birth: `${year - 31}-01-01`, date_of_birth_estimated: true });
      expect(await again({ date_of_birth: '1995-06-15' })).toEqual({ date_of_birth: '1995-06-15', date_of_birth_estimated: false });
      expect(await again({ age: '40' })).toEqual({ date_of_birth: '1995-06-15', date_of_birth_estimated: false });
      expect(await again({})).toEqual({ date_of_birth: '1995-06-15', date_of_birth_estimated: false });
    });
  });

  describe('second blood pressure reading', () => {
    const readings = async visitId => (await client.query(
      'SELECT bp_systolic, bp_diastolic, bp_systolic_2, bp_diastolic_2 FROM vitals WHERE visit_id = $1', [visitId])).rows[0];
    const HIGH = { ...VITALS, bp_systolic: 152, bp_diastolic: 96 };

    test('is saved after a high first reading; left out, it is empty', async () => {
      const retaken = await register({ english_name: 'Bp Twice', sex: 'F' }, { vitals: { ...HIGH, bp_systolic_2: 138, bp_diastolic_2: 88 } });
      expect(retaken.status).toBe(201);
      expect(await readings(retaken.body.visit_id)).toEqual({ bp_systolic: 152, bp_diastolic: 96, bp_systolic_2: 138, bp_diastolic_2: 88 });
      const once = await register({ english_name: 'Bp Once', sex: 'F' }, { vitals: HIGH });
      expect(await readings(once.body.visit_id)).toMatchObject({ bp_systolic_2: null, bp_diastolic_2: null });
    });

    test('is refused after a normal first reading, or with only one number', async () => {
      const before = await count('visits');
      const normal = await register({ english_name: 'Bp Normal', sex: 'F' }, { vitals: { ...VITALS, bp_systolic_2: 120, bp_diastolic_2: 80 } });
      expect(normal.status).toBe(400);
      const half = await register({ english_name: 'Bp Half', sex: 'F' }, { vitals: { ...HIGH, bp_systolic_2: 138 } });
      expect(half.status).toBe(400);
      expect(await count('visits')).toBe(before);
    });
  });

});
