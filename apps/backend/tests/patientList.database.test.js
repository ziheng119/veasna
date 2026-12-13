// GET /api/patients: each patient's place in today's queue, for the Patient List's Current Station
// column (routes/patients.js). Real PostgreSQL temp tables: run with RUN_DB_TESTS=1 and a configured
// apps/backend/.env.
const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { Client } = require('pg');
const path = require('path');
jest.mock('../config/db', () => ({ query: jest.fn(), pool: { connect: jest.fn() } }));
const db = require('../config/db');
const { currentVisitDate } = require('../utils/queueNumber');

(process.env.RUN_DB_TESTS === '1' ? describe : describe.skip)('Patient List current station', () => {
  let client, app, previousSecret;
  const secret = 'patient-list-test';

  beforeAll(async () => {
    require('dotenv').config({ path: path.join(__dirname, '../.env') });
    previousSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = secret;
    client = new Client({
      host: process.env.DB_HOST, port: process.env.DB_PORT, database: process.env.DB_NAME,
      user: process.env.DB_USER, password: process.env.DB_PASSWORD, connectionTimeoutMillis: 3000,
    });
    await client.connect();
    await client.query(`SET search_path TO pg_temp;
      CREATE TEMP TABLE patients (id INT PRIMARY KEY, english_name TEXT, family TEXT);
      CREATE TEMP TABLE visits (id INT PRIMARY KEY, patient_id INT, visit_date DATE, completed_at TIMESTAMP, created_at TIMESTAMP DEFAULT NOW(), with_family_at TEXT, with_family_since TIMESTAMP, queue_no TEXT);
      CREATE TEMP TABLE visit_stations (id SERIAL PRIMARY KEY, visit_id INT, station TEXT, position INT, completed_at TIMESTAMP);`);
    db.query.mockImplementation((...args) => client.query(...args));
    app = express();
    app.use('/api/patients', require('../routes/patients'));
  });

  afterAll(async () => {
    if (client) await client.end();
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });

  test('a patient discharged today shows the station they were waiting at, and their route in order', async () => {
    const today = currentVisitDate();
    await client.query(`
      INSERT INTO patients VALUES (5, 'Eng', NULL);
      INSERT INTO visits VALUES (20, 5, '${today}', NOW());
      INSERT INTO visit_stations (visit_id, station, position, completed_at) VALUES
        (20, 'triage', 1, NOW() - INTERVAL '2 hours'), (20, 'consultation', 1, NOW() - INTERVAL '1 hour'),
        (20, 'seva', 2, NULL);`);
    const res = await request(app).get('/api/patients')
      .set('Authorization', `Bearer ${jwt.sign({ id: 1, role: 'user' }, secret)}`);
    const eng = res.body.find(p => p.english_name === 'Eng');
    expect([eng.queue_visit_id, eng.finished_visit_id, eng.finished_station, eng.finished_stations])
      .toEqual([null, 20, 'seva', ['triage', 'consultation', 'seva']]);
    // Once every station is finished, it is the last one they finished.
    await client.query("UPDATE visit_stations SET completed_at = NOW() WHERE visit_id = 20 AND station = 'seva'");
    const after = (await request(app).get('/api/patients')
      .set('Authorization', `Bearer ${jwt.sign({ id: 1, role: 'user' }, secret)}`)).body.find(p => p.english_name === 'Eng');
    expect(after.finished_station).toBe('seva');
    await client.query("UPDATE visit_stations SET completed_at = NOW() - INTERVAL '3 hours' WHERE visit_id = 20 AND station = 'seva'");
    const reordered = (await request(app).get('/api/patients')
      .set('Authorization', `Bearer ${jwt.sign({ id: 1, role: 'user' }, secret)}`)).body.find(p => p.english_name === 'Eng');
    expect(reordered.finished_station).toBe('consultation');
    await client.query('DELETE FROM visit_stations; DELETE FROM visits; DELETE FROM patients;');
  });

  test('a patient waiting today shows their visit and station; finished, other-day and unqueued patients show none', async () => {
    const today = currentVisitDate();
    await client.query(`
      INSERT INTO patients VALUES (1, 'Ann', NULL), (2, 'Bo', NULL), (3, 'Chan', NULL), (4, 'Dara', NULL);
      INSERT INTO visits VALUES (10, 1, '${today}', NULL), (11, 2, '${today}', NOW()), (12, 3, '2026-01-01', NULL);
      INSERT INTO visit_stations (visit_id, station, position, completed_at) VALUES
        (10, 'triage', 1, NOW()), (10, 'dental', 2, NULL), (11, 'triage', 1, NULL), (12, 'triage', 1, NULL);`);
    const res = await request(app).get('/api/patients')
      .set('Authorization', `Bearer ${jwt.sign({ id: 1, role: 'user' }, secret)}`);
    expect(res.status).toBe(200);
    expect(res.body.map(({ english_name, queue_visit_id, current_station }) => [english_name, queue_visit_id, current_station])).toEqual([
      ['Ann', 10, 'dental'], ['Bo', null, null], ['Chan', null, null], ['Dara', null, null],
    ]);
    // Last Seen: the latest day, and when that visit was registered (orders patients seen the same day).
    const ann = res.body.find(p => p.english_name === 'Ann');
    expect(ann.last_visit_date).toBe(today);
    expect(Number.isNaN(Date.parse(ann.last_visit_at))).toBe(false);
    expect(res.body.find(p => p.english_name === 'Dara').last_visit_at).toBeNull();
    // Bo was discharged today at Triage: the visit, where they left and the route, to bring them back.
    // A patient waiting or not seen today has none.
    const bo = res.body.find(p => p.english_name === 'Bo');
    expect([bo.finished_visit_id, bo.finished_station, bo.finished_stations]).toEqual([11, 'triage', ['triage']]);
    expect([ann.finished_visit_id, res.body.find(p => p.english_name === 'Chan').finished_visit_id]).toEqual([null, null]);
    // The date filter still works alongside it.
    const filtered = await request(app).get('/api/patients').query({ visit_date: '2026-01-01' })
      .set('Authorization', `Bearer ${jwt.sign({ id: 1, role: 'user' }, secret)}`);
    expect(filtered.body.map(p => p.english_name)).toEqual(['Chan']);
  });

  test('each patient carries the queue number of the day shown: today, or the date filter\'s day', async () => {
    const today = currentVisitDate();
    const token = jwt.sign({ id: 1, role: 'user' }, secret);
    await client.query(`
      DELETE FROM visit_stations; DELETE FROM visits; DELETE FROM patients;
      INSERT INTO patients VALUES (1, 'Ann', NULL), (2, 'Bo', NULL), (3, 'Chan', NULL);
      INSERT INTO visits (id, patient_id, visit_date, completed_at, created_at, queue_no) VALUES
        (10, 1, '${today}', NULL, NOW(), '12'), (11, 2, '${today}', NOW(), NOW(), '3'),
        (12, 1, '2026-01-01', NOW(), '2026-01-01 09:00', '40'), (13, 3, '2026-01-01', NOW(), '2026-01-01 10:00', '7');`);
    const res = await request(app).get('/api/patients').set('Authorization', `Bearer ${token}`);
    expect(res.body.map(({ english_name, queue_no }) => [english_name, queue_no])).toEqual([['Ann', '12'], ['Bo', '3'], ['Chan', null]]);
    const filtered = await request(app).get('/api/patients').query({ visit_date: '2026-01-01' }).set('Authorization', `Bearer ${token}`);
    expect(filtered.body.map(({ english_name, queue_no }) => [english_name, queue_no])).toEqual([['Ann', '40'], ['Chan', '7']]);
    await client.query('DELETE FROM visit_stations; DELETE FROM visits; DELETE FROM patients;');
  });
});
