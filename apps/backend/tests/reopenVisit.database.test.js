// POST /api/queue/:visitId/reopen: bringing a finished or discharged visit back into today's
// screening (routes/queue.js). Real PostgreSQL temp tables: run with RUN_DB_TESTS=1 and a
// configured apps/backend/.env. No clinic tables or records are touched.
const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
jest.mock('../config/db', () => ({ query: jest.fn(), pool: { connect: jest.fn() } }));
const db = require('../config/db');
const { currentVisitDate } = require('../utils/queueNumber');

(process.env.RUN_DB_TESTS === '1' ? describe : describe.skip)('Bringing a finished visit back into screening', () => {
  let client, app, previousSecret;
  const secret = 'reopen-visit-test';
  const today = currentVisitDate();
  const reopen = (visitId, station) => request(app).post(`/api/queue/${visitId}/reopen`)
    .set('Authorization', `Bearer ${jwt.sign({ id: 7, role: 'user' }, secret)}`).send({ station });
  const route = async (visitId) => (await client.query(
    `SELECT station, completed_at IS NOT NULL AS done, entered_at IS NOT NULL AS entered
     FROM visit_stations WHERE visit_id = $1 ORDER BY completed_at NULLS LAST, position, id`, [visitId])).rows;
  const visit = async (visitId) => (await client.query(
    'SELECT completed_at, auto_discharged, reopened_at IS NOT NULL AS reopened, reopened_by, last_updated_by FROM visits WHERE id = $1',
    [visitId])).rows[0];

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
      CREATE TEMP TABLE users (id INT PRIMARY KEY);
      CREATE TEMP TABLE visits (id INT PRIMARY KEY, patient_id INT, visit_date DATE, completed_at TIMESTAMP,
        auto_discharged BOOLEAN NOT NULL DEFAULT FALSE, last_updated_by INT, last_updated_at TIMESTAMP DEFAULT NOW(), with_family_at TEXT, with_family_since TIMESTAMP);
      CREATE TEMP TABLE visit_stations (id SERIAL PRIMARY KEY, visit_id INT REFERENCES visits(id), station TEXT, position INT,
        entered_at TIMESTAMP, completed_at TIMESTAMP, family_ready_at TIMESTAMP, last_updated_by INT,
        last_updated_at TIMESTAMP DEFAULT NOW(), UNIQUE (visit_id, station));`);
    // The columns this change adds, from the migration itself.
    await client.query(fs.readFileSync(path.join(__dirname, '../migrations/037_reopened_visits.sql'), 'utf8'));
    const history = fs.readFileSync(path.join(__dirname, '../migrations/010_station_route_history.sql'), 'utf8');
    await client.query(history.replace('CREATE TABLE IF NOT EXISTS', 'CREATE TEMP TABLE IF NOT EXISTS'));
    db.query.mockImplementation((...args) => client.query(...args));
    db.pool.connect.mockResolvedValue({ query: (...args) => client.query(...args), release: () => {} });
    app = express();
    app.use(express.json());
    app.use('/api/queue', require('../routes/queue'));
  });

  beforeEach(async () => {
    await client.query(`TRUNCATE pg_temp.visit_station_route_history, pg_temp.visit_stations, pg_temp.visits, pg_temp.users RESTART IDENTITY CASCADE;
      INSERT INTO users VALUES (1), (7);
      -- Visit 1: finished Triage and Consult today. Visit 2: discharged at Triage with Partner NGO left.
      INSERT INTO visits (id, patient_id, visit_date, completed_at, last_updated_by) VALUES
        (1, 1, '${today}', NOW(), 1), (2, 2, '${today}', NOW(), 1);
      INSERT INTO visit_stations (visit_id, station, position, entered_at, completed_at, last_updated_by) VALUES
        (1, 'triage', 1, NOW() - INTERVAL '2 hours', NOW() - INTERVAL '90 minutes', 1),
        (1, 'consultation', 2, NOW() - INTERVAL '90 minutes', NOW() - INTERVAL '1 hour', 1),
        (2, 'triage', 1, NOW() - INTERVAL '1 hour', NULL, 1),
        (2, 'seva', 2, NULL, NULL, 1);`);
  });

  afterAll(async () => {
    if (client) await client.end();
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });

  test('a finished patient comes back at a station they finished, which starts afresh', async () => {
    const res = await reopen(1, 'consultation');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ visit_id: 1, current_station: 'consultation', stations: ['triage', 'consultation'] });
    expect(await route(1)).toEqual([
      { station: 'triage', done: true, entered: true },
      { station: 'consultation', done: false, entered: true },
    ]);
    expect(await visit(1)).toEqual({ completed_at: null, auto_discharged: false, reopened: true, reopened_by: 7, last_updated_by: 7 });
    // The route before is kept for the audit trail.
    const { rows } = await client.query('SELECT previous_stations, requested_stations, last_updated_by FROM visit_station_route_history');
    expect(rows).toHaveLength(1);
    expect(rows[0].requested_stations).toEqual(['consultation']);
    expect(rows[0].previous_stations.map(s => [s.station, s.completed_at !== null])).toEqual([['triage', true], ['consultation', true]]);
    expect(rows[0].last_updated_by).toBe(7);
  });

  test('a patient discharged early comes back with the stations they never reached still to go', async () => {
    const res = await reopen(2, 'triage');
    expect(res.status).toBe(200);
    expect(res.body.stations).toEqual(['triage', 'seva']);
    expect(await route(2)).toEqual([
      { station: 'triage', done: false, entered: true },
      { station: 'seva', done: false, entered: false },
    ]);
  });

  test('going back to an earlier station puts it first; stations finished after it stay finished', async () => {
    expect((await reopen(1, 'triage')).status).toBe(200);
    expect(await route(1)).toEqual([
      { station: 'consultation', done: true, entered: true },
      { station: 'triage', done: false, entered: true },
    ]);
  });

  test('refuses a station not on the route, an open visit, another day and a second open visit', async () => {
    const offRoute = await reopen(1, 'dental');
    expect(offRoute.status).toBe(400);
    expect(offRoute.body.error).toMatch(/station on their route/);
    expect((await reopen(1, 'not-a-station')).status).toBe(400);

    await client.query('UPDATE visits SET completed_at = NULL WHERE id = 2');
    expect((await reopen(2, 'triage')).status).toBe(409);

    await client.query("UPDATE visits SET visit_date = '2026-01-01', auto_discharged = TRUE WHERE id = 1");
    const earlier = await reopen(1, 'triage');
    expect(earlier.status).toBe(409);
    expect(earlier.body.error).toMatch(/Only today's visits/);

    await client.query(`UPDATE visits SET visit_date = '${today}' WHERE id = 1;
      INSERT INTO visits (id, patient_id, visit_date, completed_at, last_updated_by) VALUES (3, 1, '${today}', NULL, 1);`);
    const twice = await reopen(1, 'triage');
    expect(twice.status).toBe(409);
    expect(twice.body.error).toMatch(/another visit/);
    // Nothing changed for the refused visit.
    expect((await visit(1)).reopened).toBe(false);
    expect((await reopen(99, 'triage')).status).toBe(404);
  });
});
