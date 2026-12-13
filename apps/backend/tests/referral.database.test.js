// Opt-in integration checks use only this connection's temporary tables.
const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
jest.mock('../config/db', () => ({ query: jest.fn() }));
const db = require('../config/db');

(process.env.RUN_DB_TESTS === '1' ? describe : describe.skip)('Referral persistence', () => {
  let client, app, previousSecret;
  const secret = 'referral-test-secret';
  const token = jwt.sign({ id: 1, role: 'admin' }, secret);
  const get = () => request(app).get('/consultation/1').set('Authorization', `Bearer ${token}`);
  const save = data => request(app).post('/referral/1').set('Authorization', `Bearer ${token}`).send(data);
  const draft = { referralType: 'Dentist\n', reason: 'Assessment', illness: '', duration: '', referralDate: '2026-10-20' };
  beforeAll(async () => {
    require('dotenv').config({ path: path.join(__dirname, '../.env') });
    previousSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = secret;
    client = new Client({ host: process.env.DB_HOST, port: process.env.DB_PORT, database: process.env.DB_NAME, user: process.env.DB_USER, password: process.env.DB_PASSWORD, connectionTimeoutMillis: 3000 });
    await client.connect();
    await client.query(`SET search_path TO pg_temp;
      CREATE TEMP TABLE users (id INT PRIMARY KEY, username TEXT);
      INSERT INTO users VALUES (1,'Clinician One');
      CREATE TEMP TABLE visits (id INT PRIMARY KEY, with_family_at TEXT, with_family_since TIMESTAMP, visit_date DATE DEFAULT '2026-10-20');
      INSERT INTO visits VALUES (1);
      CREATE TEMP TABLE visit_stations (visit_id INT, station TEXT, completed_at TIMESTAMP);
      CREATE TEMP TABLE consultation (id SERIAL, visit_id INT UNIQUE, notes TEXT, condition_categories TEXT[], prescription TEXT, require_referral BOOLEAN, doctor_names TEXT[] NOT NULL DEFAULT '{}', last_updated_by INT, last_updated_at TIMESTAMP DEFAULT NOW(), created_at TIMESTAMP DEFAULT NOW());
      CREATE TEMP TABLE hef (visit_id INT PRIMARY KEY, has_hef BOOLEAN, has_nssf BOOLEAN, has_at_risk_card BOOLEAN, last_updated_at TIMESTAMP DEFAULT NOW());
    `);
    const setup = fs.readFileSync(path.join(__dirname, '../db_setup.sql'), 'utf8');
    // Start with the old schema to exercise upgrading existing installations.
    const table = setup.match(/CREATE TABLE referral \([\s\S]*?\n\);/)[0]
      .replace(/^    (signature JSONB|signer_id INTEGER REFERENCES users\(id\)|signer_name TEXT|signed_at TIMESTAMPTZ),\r?\n/gm, '');
    await client.query(table.replace('CREATE TABLE', 'CREATE TEMP TABLE'));
    const migration = fs.readFileSync(path.join(__dirname, '../migrations/011_referral_signature.sql'), 'utf8');
    await client.query(migration);
    await client.query(migration); // Idempotence.
    db.query.mockImplementation((...args) => client.query(...args));
    app = express(); app.use(express.json()); app.use(require('../routes/visits'));
  });
  afterAll(async () => {
    if (client) await client.end();
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });
  test('saves before consultation, derives signer on server, reloads and invalidates ETag', async () => {
    const signature = [[[0, 0], [1, 1]]];
    const saved = await save({ ...draft, signature, signerName: 'Forged name', signerId: 999 });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ signature, signer_name: 'Clinician One', signer_id: 1, last_updated_by: 1 });
    expect(saved.body.signed_at).toBeTruthy();
    const loaded = await get();
    expect(loaded.body.signature).toEqual(signature);
    expect(loaded.body.referral_type).toBe('Dentist\n');
    const unchanged = await get().set('If-None-Match', loaded.headers.etag);
    expect(unchanged.status).toBe(304);
    expect((await save({ ...draft, reason: 'Updated', signature: null })).status).toBe(200);
    const updated = await get().set('If-None-Match', loaded.headers.etag);
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({ reason: 'Updated', signature: null, signer_name: null, signer_id: null, signed_at: null });
  });
  test("the doctor's name is saved, returned for printing and cleared when left blank", async () => {
    const saved = await save({ ...draft, doctorName: '  Dr Nadia Wong ' });
    expect(saved.status).toBe(200);
    expect(saved.body.doctor_name).toBe('Dr Nadia Wong');
    expect((await get()).body.doctor_name).toBe('Dr Nadia Wong');
    // Older clients that don't send it, or a blank choice, leave no doctor named.
    expect((await save(draft)).body.doctor_name).toBeNull();
    expect((await save({ ...draft, doctorName: '' })).body.doctor_name).toBeNull();
    for (const doctorName of [42, 'x'.repeat(101), ['Dr']]) {
      expect((await save({ ...draft, doctorName })).status).toBe(400);
    }
  });
  test('migration 023 adds the doctor column and resets the destination list only once', async () => {
    await client.query(`CREATE TEMP TABLE form_options (list_key TEXT PRIMARY KEY, items JSONB, last_updated_by INT);
      INSERT INTO form_options VALUES ('referral_destinations', '[{"id":"Bong Bondol","label":"Bong Bondol"}]', 1),
        ('snellen', '[{"id":"20/20","label":"20/20"}]', 1);`);
    // Every table it touches is pointed at the temporary schema, so the test can never change the
    // clinic database's own tables.
    const migration = fs.readFileSync(path.join(__dirname, '../migrations/023_referral_doctor_destinations.sql'), 'utf8')
      .replace('ALTER TABLE referral', 'ALTER TABLE pg_temp.referral')
      .replace('CREATE TABLE IF NOT EXISTS applied_data_changes', 'CREATE TEMP TABLE IF NOT EXISTS applied_data_changes')
      .replace('INSERT INTO applied_data_changes', 'INSERT INTO pg_temp.applied_data_changes')
      .replace('DELETE FROM form_options', 'DELETE FROM pg_temp.form_options');
    expect(migration.match(/pg_temp\.|TEMP TABLE/g)).toHaveLength(4);
    await client.query(migration);
    expect((await client.query('SELECT list_key FROM form_options ORDER BY list_key')).rows).toEqual([{ list_key: 'snellen' }]);
    // A list saved afterwards on the Station data page survives later start-ups.
    await client.query(`INSERT INTO form_options VALUES ('referral_destinations', '[{"id":"Optician","label":"Optician"}]', 1)`);
    await client.query(migration);
    expect((await client.query("SELECT items FROM form_options WHERE list_key = 'referral_destinations'")).rows[0].items)
      .toEqual([{ id: 'Optician', label: 'Optician' }]);
    expect((await client.query("SELECT 1 FROM information_schema.columns WHERE table_schema LIKE 'pg_temp%' AND table_name = 'referral' AND column_name = 'doctor_name'")).rows).toHaveLength(1);
    await client.query('DROP TABLE pg_temp.form_options; DROP TABLE pg_temp.applied_data_changes');
  });
  test('rejects invalid signatures and unauthenticated requests', async () => {
    expect((await save({ ...draft, signature: '<svg/>' })).status).toBe(400);
    expect((await request(app).post('/referral/1').send(draft)).status).toBe(401);
  });
  test('unchanged signature preserves original signer; edited and cleared signatures persist', async () => {
    await client.query("INSERT INTO users VALUES (2,'Clinician Two')");
    const signature = [[[0, 0], [1, 1]]];
    const original = await save({ ...draft, signature });
    const secondToken = jwt.sign({ id: 2, role: 'admin' }, secret);
    const edit = data => request(app).post('/referral/1').set('Authorization', `Bearer ${secondToken}`).send({ ...draft, ...data });
    const unchanged = await edit({ reason: 'Changed text', signature });
    expect(unchanged.body).toMatchObject({ signature, signer_id: 1, signer_name: 'Clinician One', signed_at: original.body.signed_at, last_updated_by: 2 });
    const changed = [[[0.1, 0.2], [0.5, 0.6]]];
    expect((await edit({ signature: changed })).body).toMatchObject({ signature: changed, signer_id: 2, signer_name: 'Clinician Two' });
    expect((await get()).body.signature).toEqual(changed);
    expect((await edit({ signature: null })).body).toMatchObject({ signature: null, signer_id: null, signer_name: null, signed_at: null });
  });
  test('deletes only the selected visit, preserves notes, clears flag and supports recreation', async () => {
    await client.query("INSERT INTO visits VALUES (2); INSERT INTO referral (visit_id, referral_type, illness, duration, reason, last_updated_by) VALUES (2,'Dentist','','','Other patient',1)");
    await save(draft);
    const notes = await request(app).post('/consultation/1').set('Authorization', `Bearer ${token}`)
      .send({ notes: 'Keep notes', prescription: 'Keep prescription', require_referral: false });
    expect(notes.status).toBe(200);
    expect(notes.body.require_referral).toBe(true); // Derived from the saved record.
    const before = await get();
    const remove = () => request(app).delete('/referral/1').set('Authorization', `Bearer ${token}`);
    expect((await request(app).delete('/referral/1')).status).toBe(401);
    expect((await request(app).delete('/referral/invalid').set('Authorization', `Bearer ${token}`)).status).toBe(400);
    const removed = await remove();
    expect(removed.status).toBe(200);
    const after = await get().set('If-None-Match', before.headers.etag);
    expect(after.status).toBe(200);
    // The notes' new version, for the notes form on this device.
    expect(removed.body.consultation_updated_at).toBe(after.body.last_updated_at);
    expect(after.body).toMatchObject({ notes: 'Keep notes', prescription: 'Keep prescription', require_referral: false, referral_type: null, last_updated_by: 1 });
    expect((await client.query('SELECT visit_id FROM referral')).rows).toEqual([{ visit_id: 2 }]);
    expect((await remove()).status).toBe(200); // repeating it is harmless
    expect((await save(draft)).status).toBe(200);
    expect((await get()).body.require_referral).toBe(true);
  });
  test('users create and change referrals and notes; simultaneous first saves keep one referral', async () => {
    await client.query('INSERT INTO visits (id) VALUES (50)');
    const userToken = jwt.sign({ id: 1, role: 'user' }, secret);
    const submit = reason => request(app).post('/referral/50').set('Authorization', `Bearer ${userToken}`).send({ ...draft, reason });
    const results = await Promise.all([submit('First'), submit('Other')]);
    expect(results.map(result => result.status)).toEqual([200, 200]);
    expect((await client.query('SELECT reason FROM referral WHERE visit_id=50')).rows).toHaveLength(1);
    // Doctors can add to a saved referral (utils/permissions.js canEditSavedRecords).
    expect((await submit('Changed by user')).status).toBe(200);
    expect((await client.query('SELECT reason, last_updated_by FROM referral WHERE visit_id=50')).rows[0])
      .toEqual({ reason: 'Changed by user', last_updated_by: 1 });
    const notes = data => request(app).post('/consultation/50').set('Authorization', `Bearer ${userToken}`).send(data);
    expect((await notes({ notes: 'Initial notes' })).status).toBe(200);
    expect((await notes({ notes: 'Changed notes' })).status).toBe(200);
    expect((await client.query('SELECT notes FROM consultation WHERE visit_id=50')).rows[0].notes).toBe('Changed notes');
    expect((await request(app).post('/referral/50').set('Authorization', `Bearer ${token}`).send({ ...draft, reason: 'Admin edit' })).status).toBe(200);
    // Saving with an unknown role is refused and changes nothing.
    const unknown = jwt.sign({ id: 1, role: 'visitor' }, secret);
    expect((await request(app).post('/referral/50').set('Authorization', `Bearer ${unknown}`).send({ ...draft, reason: 'No' })).status).toBe(403);
    expect((await client.query('SELECT reason FROM referral WHERE visit_id=50')).rows[0].reason).toBe('Admin edit');
    await client.query('DELETE FROM referral WHERE visit_id=50');
    await client.query('DELETE FROM consultation WHERE visit_id=50');
    await client.query('DELETE FROM visits WHERE id=50');
  });
  test('daily batch filters by date, includes completed and undated drafts, and validates input', async () => {
    await client.query(`
      ALTER TABLE visits ADD COLUMN patient_id INT DEFAULT 1,
        ADD COLUMN created_at TIMESTAMP DEFAULT NOW(),
        ADD COLUMN completed_at TIMESTAMP;
      CREATE TEMP TABLE patients (id INT, english_name TEXT, khmer_name TEXT, sex TEXT, address TEXT, date_of_birth DATE,
        date_of_birth_estimated BOOLEAN NOT NULL DEFAULT FALSE);
      INSERT INTO patients VALUES (1,'Patient','','F','Address','2000-01-01');
      UPDATE visits SET completed_at=NOW() WHERE id=1;
      INSERT INTO visits (id) VALUES (3),(4),(5);
      UPDATE visits SET visit_date='2026-10-19' WHERE id=4;
      INSERT INTO referral (visit_id, referral_type, illness, duration, reason, last_updated_by) VALUES
        (3,'Dentist','','','Undated draft',1), (4,'Dentist','','','Yesterday',1);
    `);
    const daily = (query) => request(app).get('/referrals').set('Authorization', `Bearer ${token}`).query(query);
    const response = await daily({ date: '2026-10-20' });
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.map(row => row.visit_id)).toEqual([1, 2, 3]);
    expect(response.body[0]).toHaveProperty('doctor_name', null);
    expect(response.body[0]).toMatchObject({ patient_id: 1, date_of_birth: '2000-01-01', referral_date: '2026-10-20' });
    expect(response.body[2].signature).toBeNull();
    expect(response.body[0]).not.toHaveProperty('location_id');
    expect((await daily({ date: '2026-10-22' })).body).toEqual([]);
    // A period (both days included) and every date list earlier days first.
    expect((await daily({ from: '2026-10-19', to: '2026-10-20' })).body.map(row => row.visit_id)).toEqual([4, 1, 2, 3]);
    expect((await daily({ all: 'true' })).body.map(row => row.visit_id)).toEqual([4, 1, 2, 3]);
    // An older client still sends a location; it is ignored.
    expect((await daily({ location_id: 1, date: '2026-10-20' })).body.map(row => row.visit_id)).toEqual([1, 2, 3]);
    expect((await daily({ from: '2026-10-21', to: '2026-10-20' })).status).toBe(400);
    for (const query of [{}, { date: '2026-02-30' }]) {
      expect((await daily(query)).status).toBe(400);
    }
    expect((await request(app).get('/referrals').query({ date: '2026-10-20' })).status).toBe(401);
    // A referral counts on its screening day, not on the day the patient goes to the hospital.
    await client.query(`UPDATE referral SET referral_date='2026-12-16' WHERE visit_id=2;
      INSERT INTO hef (visit_id, has_hef, has_nssf, has_at_risk_card) VALUES (2, false, true, true)`);
    const screened = (await daily({ date: '2026-10-20' })).body;
    expect(screened.map(row => row.visit_id)).toEqual([1, 2, 3]);
    expect(screened[1]).toMatchObject({ referral_date: '2026-12-16', visit_date: '2026-10-20', has_at_risk_card: true });
    expect((await daily({ date: '2026-12-16' })).body).toEqual([]);
    // The single referral's record also carries the screening day and the at-risk card answer.
    const consultation = (await request(app).get('/consultation/2').set('Authorization', `Bearer ${token}`)).body;
    expect(consultation).toMatchObject({ visit_date: '2026-10-20', has_at_risk_card: true });
  });
  test('condition selections persist, reject invalid input, can be changed by users and preserve labels for older clients', async () => {
    const migration = fs.readFileSync(path.join(__dirname, '../migrations/015_consultation_conditions.sql'), 'utf8');
    await client.query(migration); await client.query(migration);
    await client.query('INSERT INTO visits (id) VALUES (51)');
    const userToken = jwt.sign({id:1,role:'user'},secret);
    const saveNotes = (auth,body) => request(app).post('/consultation/51').set('Authorization','Bearer '+auth).send(body);
    expect((await saveNotes(userToken,{notes:'Initial',condition_categories:['diabetes','hypertension']})).status).toBe(200);
    expect((await request(app).get('/consultation/51').set('Authorization','Bearer '+token)).body.condition_categories).toEqual(['diabetes','hypertension']);
    expect((await saveNotes(userToken,{notes:'Initial',condition_categories:['skin']})).body.condition_categories).toEqual(['skin']);
    expect((await saveNotes(token,{notes:'Older client'})).body.condition_categories).toEqual(['skin']);
    for (const value of ['diabetes',['unknown'],['diabetes','diabetes'],[null],{}]) {
      expect((await saveNotes(token,{condition_categories:value})).status).toBe(400);
    }
    expect((await saveNotes(token,{condition_categories:[]})).body.condition_categories).toEqual([]);
    expect((await saveNotes(token,{condition_categories:null})).body.condition_categories).toBeNull();
  });

});
