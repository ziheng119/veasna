// Screening-day accounts (utils/dayScope.js), the Accounts API (routes/accounts.js) and editable
// form options (routes/formOptions.js), against temporary tables only.
const express = require('express');
const request = require('supertest');
const path = require('path');
const fs = require('fs');
const { Client } = require('pg');
jest.mock('../config/db', () => ({
  query: jest.fn(), pool: { connect: jest.fn() },
  hashPassword: password => require('bcrypt').hash(password, 4),
  comparePassword: (password, hash) => require('bcrypt').compare(password, hash),
}));
const db = require('../config/db');
const { localDate } = require('../utils/validation');

(process.env.RUN_DB_TESTS === '1' ? describe : describe.skip)('Screening-day accounts', () => {
  let client, app, previousSecret;
  const today = localDate();
  const tokens = {};
  const as = (name, method, url) => request(app)[method](url).set('Authorization', 'Bearer ' + tokens[name]);

  beforeAll(async () => {
    require('dotenv').config({ path: path.join(__dirname, '../.env') });
    previousSecret = process.env.JWT_SECRET; process.env.JWT_SECRET = 'day-accounts-test';
    client = new Client({ host: process.env.DB_HOST, port: process.env.DB_PORT, database: process.env.DB_NAME,
      user: process.env.DB_USER, password: process.env.DB_PASSWORD, connectionTimeoutMillis: 3000 });
    await client.connect();
    const hash = await db.hashPassword('pw-1234');
    await client.query(`SET search_path TO pg_temp;
      CREATE TEMP TABLE users (id SERIAL PRIMARY KEY, username TEXT, password_hash TEXT, role TEXT DEFAULT 'user',
        is_active BOOLEAN DEFAULT TRUE, created_at TIMESTAMP DEFAULT NOW());
      CREATE UNIQUE INDEX test_username ON users (LOWER(username));
      CREATE TEMP TABLE patients (id INT PRIMARY KEY, english_name TEXT, khmer_name TEXT, face_id TEXT,
        date_of_birth DATE, date_of_birth_estimated BOOLEAN NOT NULL DEFAULT FALSE, sex TEXT, address TEXT, phone_number TEXT, nid TEXT, family TEXT);
      INSERT INTO patients (id, english_name) VALUES (1, 'Alice Returning'), (2, 'Bob Earlier');
      CREATE TEMP TABLE visits (id INT PRIMARY KEY, patient_id INT, visit_date DATE, completed_at TIMESTAMP, created_at TIMESTAMP DEFAULT NOW(), with_family_at TEXT, with_family_since TIMESTAMP, queue_no TEXT);
      INSERT INTO visits VALUES (10, 1, '2025-01-01', NOW()), (11, 1, '${today}', NULL), (20, 2, '2025-01-01', NOW());
      CREATE TEMP TABLE visit_stations (id SERIAL PRIMARY KEY, visit_id INT, station TEXT, position INT, completed_at TIMESTAMP);
      CREATE TEMP TABLE audit (author INT REFERENCES users(id));`);
    await client.query(fs.readFileSync(path.join(__dirname, '../migrations/020_day_accounts_form_options.sql'), 'utf8'));
    await client.query(fs.readFileSync(path.join(__dirname, '../migrations/028_account_permissions.sql'), 'utf8'));
    await client.query(`INSERT INTO users (username, password_hash, role, screening_date) VALUES
      ('admin', $1, 'admin', NULL), ('user', $1, 'user', NULL), ('today_village', $1, 'user', $2), ('jan_village', $1, 'user', '2025-01-01')`,
      [hash, today]);
    // Same day, other permissions: everything about past patients; past patients but not their earlier
    // visits; nothing ticked; pharmacy and printing.
    await client.query(`INSERT INTO users (username, password_hash, role, screening_date, permissions) VALUES
      ('past_village', $1, 'user', $2, '{view_today,edit_today,view_past,edit_past}'),
      ('patients_village', $1, 'user', $2, '{view_today,edit_today,view_past}'),
      ('readonly_village', $1, 'user', $2, '{}'),
      ('stock_village', $1, 'user', $2, '{view_today,edit_today,pharmacy,print}')`, [hash, today]);
    db.query.mockImplementation((...args) => client.query(...args));
    db.pool.connect.mockResolvedValue({ query: (...args) => client.query(...args), release() {} });
    app = express(); app.use(express.json());
    app.use(require('../middleware/authorizeApi').authorizeApi);
    app.use('/auth', require('../routes/session'));
    app.use('/patients', require('../routes/patients'));
    app.use('/accounts', require('../routes/accounts'));
    app.use('/form-options', require('../routes/formOptions'));
    // Everything else only checks the gate in front of it.
    app.all('*', (_req, res) => res.sendStatus(200));
    for (const name of ['admin', 'user', 'today_village', 'past_village', 'patients_village', 'readonly_village', 'stock_village']) {
      const login = await request(app).post('/auth/login').send({ username: name, password: 'pw-1234' });
      expect(login.status).toBe(200);
      tokens[name] = login.body.token;
    }
    // jan_village's day is over, so it can't sign in: a token from back then, as a device still signed in has.
    const { rows: [jan] } = await client.query("SELECT id FROM users WHERE username = 'jan_village'");
    tokens.jan_village = require('jsonwebtoken').sign({ id: jan.id, username: 'jan_village', role: 'user' }, process.env.JWT_SECRET, { expiresIn: '1d' });
  }, 30000); // Hashing and several sign-ins can be slow while the other suites run.
  afterAll(async () => {
    if (client) await client.end();
    if (previousSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previousSecret;
  });

  test('a sign-in close to expiry is renewed on /auth/me with the current role; an expired one gets 401', async () => {
    const jwt = require('jsonwebtoken');
    const { rows: [account] } = await client.query("SELECT id FROM users WHERE username = 'today_village'");
    const me = token => request(app).get('/auth/me').set('Authorization', 'Bearer ' + token);
    // Fresh from sign-in: nothing to renew.
    expect((await me(tokens.today_village)).body.token).toBeUndefined();
    // A day left, and an out-of-date role in the old token: the new one has a week and the database's role.
    const old = jwt.sign({ id: account.id, username: 'today_village', role: 'admin' }, process.env.JWT_SECRET, { expiresIn: '1d' });
    const renewed = (await me(old)).body.token;
    const payload = jwt.verify(renewed, process.env.JWT_SECRET);
    expect(payload).toMatchObject({ id: account.id, username: 'today_village', role: 'user' });
    expect(payload.exp - Date.now() / 1000).toBeGreaterThan(6.9 * 86400);
    expect((await me(renewed)).status).toBe(200);
    const expired = jwt.sign({ id: account.id, role: 'user' }, process.env.JWT_SECRET, { expiresIn: -10 });
    const res = await me(expired);
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Your sign-in has expired. Please sign in again.');
  });

  test("a day account lists only patients queued on its day; other non-admins see today's; the admin sees everyone", async () => {
    const me = (await as('today_village', 'get', '/auth/me')).body;
    expect(me.screening_date).toBe(today);
    // The host's clock comes with the profile, so a device with a wrong clock still uses the host's date.
    expect(me).toMatchObject({ server_date: today, utc_offset_minutes: -new Date().getTimezoneOffset() });
    expect(Math.abs(Date.parse(me.server_time) - Date.now())).toBeLessThan(5000);
    expect(me.permissions).toEqual(['view_today', 'edit_today']);
    expect((await as('today_village', 'get', '/patients')).body.map(p => p.id)).toEqual([1]);
    // An older device still sends a location; it is ignored.
    expect((await as('today_village', 'get', '/patients?location_id=3')).body.map(p => p.id)).toEqual([1]);
    // An account without a screening date is limited to the host's clinic day.
    expect((await as('user', 'get', '/patients')).body.map(p => p.id)).toEqual([1]);
    expect((await as('admin', 'get', '/patients')).body.map(p => p.id).sort()).toEqual([1, 2]);
    expect((await as('admin', 'get', '/auth/me')).body.permissions).toContain('analytics');
    expect((await as('today_village', 'get', '/patients/search?q=e')).body.map(p => p.id)).toEqual([1]);
  });

  test("a day account opens that day's patients and visits; earlier ones need See past patients / visits", async () => {
    expect((await as('today_village', 'get', '/patient/1')).status).toBe(200);
    expect((await as('today_village', 'get', '/patient/visit/11')).status).toBe(200);
    const history = await as('today_village', 'get', '/patient/visit/10'); // Alice's earlier visit
    expect(history.status).toBe(404);
    expect(history.body.message).toMatch(/See past visits/);
    expect((await as('today_village', 'get', '/patient/2')).status).toBe(404);
    expect((await as('today_village', 'get', '/patient/visit/20')).status).toBe(404);
    expect((await as('today_village', 'get', '/visits/vitals/2/20')).status).toBe(404);
    expect((await as('today_village', 'get', '/patients/2/history')).status).toBe(403); // unknown to the scope: refused
    expect((await as('user', 'get', '/patient/2')).status).toBe(404);
    expect((await as('user', 'get', '/patient/visit/10')).status).toBe(404);
    // See past patients: every patient, but only that day's visits.
    expect((await as('patients_village', 'get', '/patient/2')).status).toBe(200);
    expect((await as('patients_village', 'get', '/patient/visit/20')).status).toBe(404);
    expect((await as('patients_village', 'get', '/visits/vitals/2/20')).status).toBe(404);
    expect((await as('patients_village', 'get', '/patients')).body.map(p => p.id).sort()).toEqual([1, 2]);
    // Edit past visits brings See past visits with it.
    expect((await as('past_village', 'get', '/patient/visit/20')).status).toBe(200);
    expect((await as('admin', 'get', '/patient/2')).status).toBe(200);
  });

  test('a returning patient can be found by name to be queued, with identifying details only', async () => {
    const found = (await as('today_village', 'get', '/patients/lookup?q=Bob')).body;
    expect(found.map(p => p.id)).toEqual([2]);
    expect(Object.keys(found[0]).sort()).toEqual(['address', 'date_of_birth', 'date_of_birth_estimated', 'english_name', 'face_id', 'family', 'id', 'khmer_name', 'nid', 'phone_number', 'sex']);
    expect((await as('today_village', 'get', '/patients/lookup?q=Bo')).body).toEqual([]);
  });

  test("a day account saves only to its day's visits, and only on that day", async () => {
    expect((await as('today_village', 'post', '/visits/dental/11')).status).toBe(200);
    expect((await as('today_village', 'post', '/visits/dental/10')).status).toBe(403); // Alice's earlier visit
    expect((await as('today_village', 'post', '/family').send({ patient_id: 1, with_patient_id: 2 })).status).toBe(403);
    // Group families: that day's patients only.
    expect((await as('today_village', 'post', '/family/group').send({ patient_ids: [1] })).status).toBe(200);
    expect((await as('today_village', 'post', '/family/group').send({ patient_ids: [1, 2] })).status).toBe(403);
    expect((await as('today_village', 'post', '/registration')).status).toBe(200);
  });

  test('once its day is over, a day account is signed out and cannot sign in; its records stay', async () => {
    const login = await request(app).post('/auth/login').send({ username: 'jan_village', password: 'pw-1234' });
    expect(login.status).toBe(403);
    expect(login.body.message).toContain('2025-01-01');
    expect(login.body.token).toBeUndefined();
    // A wrong password still reads as a wrong password, so the message doesn't confirm the account exists.
    expect((await request(app).post('/auth/login').send({ username: 'jan_village', password: 'nope' })).status).toBe(401);
    // 401, so a device still signed in with it signs out, for reading as well as saving.
    for (const [method, url] of [['get', '/auth/me'], ['get', '/patients'], ['post', '/registration']]) {
      const res = await as('jan_village', method, url);
      expect(res.status).toBe(401);
      expect(res.body.message).toContain('has ended');
    }
    // Not removed or disabled: the admin still sees it, and what it entered still names it.
    const accounts = (await as('admin', 'get', '/accounts')).body;
    const jan = accounts.find(a => a.username === 'jan_village');
    expect(jan).toMatchObject({ is_active: true, screening_date: '2025-01-01' });
    // Fixed accounts have no day to end.
    expect((await as('user', 'get', '/auth/me')).status).toBe(200);
    expect((await as('admin', 'get', '/auth/me')).status).toBe(200);
  });

  test("a day account corrects that day's patients and visits on Patient Details, nobody else's", async () => {
    expect((await as('today_village', 'put', '/patient/1')).status).toBe(200);
    expect((await as('today_village', 'put', '/patient/2')).status).toBe(403); // not queued today
    for (const url of ['/visits/11', '/visits/11/vitals', '/visits/11/tb']) {
      expect((await as('today_village', 'put', url)).status).toBe(200);
    }
    expect((await as('today_village', 'put', '/visits/10/vitals')).status).toBe(403); // Alice's earlier visit
    expect((await as('today_village', 'delete', '/visits/11')).status).toBe(403); // deleting stays admin-only
  });

  test('analytics, bulk referrals and downloads need their permission; accounts are for the admin only', async () => {
    for (const name of ['user', 'today_village']) {
      for (const url of ['/analytics', '/visits/referrals', '/export/patients', '/accounts']) {
        expect((await as(name, 'get', url)).status).toBe(403);
      }
    }
    const refused = await as('today_village', 'get', '/analytics');
    expect(refused.body).toMatchObject({ missing_permission: 'analytics' });
    expect(refused.body.message).toMatch(/"Analytics" permission/);
    for (const url of ['/visits/referrals', '/export/patients']) expect((await as('stock_village', 'get', url)).status).toBe(200);
    expect((await as('stock_village', 'get', '/accounts')).status).toBe(403);
    expect((await as('admin', 'get', '/export/patients')).status).toBe(200);
  });

  test('"see past patients" opens every patient and visit; "edit past visits" saves to them', async () => {
    expect((await as('past_village', 'get', '/patients')).body.map(p => p.id).sort()).toEqual([1, 2]);
    expect((await as('past_village', 'get', '/patient/2')).status).toBe(200);
    expect((await as('past_village', 'get', '/patient/visit/20')).status).toBe(200);
    expect((await as('past_village', 'post', '/visits/dental/10')).status).toBe(200);
    expect((await as('past_village', 'put', '/visits/20/vitals')).status).toBe(200);
    // Without it, the refusal says which permission is missing.
    const refused = await as('today_village', 'post', '/visits/dental/10');
    expect(refused.status).toBe(403);
    expect(refused.body.message).toMatch(/Edit past visits/);
    expect((await as('today_village', 'get', '/patient/2')).body.message).toMatch(/See past patients/);
  });

  test('an account with nothing ticked works from the station queues only and cannot save', async () => {
    const list = await as('readonly_village', 'get', '/patients');
    expect(list.status).toBe(403);
    expect(list.body).toMatchObject({ missing_permission: 'view_today' });
    expect((await as('readonly_village', 'get', '/queue')).status).toBe(200);
    expect((await as('readonly_village', 'get', '/patient/1')).status).toBe(200);
    for (const [method, url] of [['post', '/visits/dental/11'], ['post', '/registration'], ['put', '/visits/11/vitals'], ['post', '/queue/11/complete']]) {
      const res = await as('readonly_village', method, url);
      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({ missing_permission: 'edit_today' });
    }
  });

  test('pharmacy stock needs the pharmacy permission', async () => {
    expect((await as('today_village', 'post', '/pharmacy')).status).toBe(403);
    expect((await as('today_village', 'patch', '/pharmacy/1')).body).toMatchObject({ missing_permission: 'pharmacy' });
    expect((await as('stock_village', 'post', '/pharmacy')).status).toBe(200);
    expect((await as('stock_village', 'post', '/pharmacy/1/dispense')).status).toBe(200);
    expect((await as('stock_village', 'delete', '/pharmacy/1')).status).toBe(403); // deleting stays admin-only
  });

  test('migration 035 gives See past visits to accounts that saw past patients, once, and makes See past patients a default', async () => {
    const perms = async name => (await client.query('SELECT permissions FROM users WHERE username = $1', [name])).rows[0].permissions;
    const migration = fs.readFileSync(path.join(__dirname, '../migrations/035_view_past_visits.sql'), 'utf8');
    await client.query('BEGIN');
    try {
      await client.query(migration);
      expect(await perms('past_village')).toEqual(['view_today', 'edit_today', 'view_past', 'edit_past', 'view_past_visits']);
      expect(await perms('patients_village')).toEqual(['view_today', 'edit_today', 'view_past', 'view_past_visits']);
      expect(await perms('today_village')).toEqual(['view_today', 'edit_today']);
      // Unticked later by the admin: running it again on the next start leaves that alone.
      await client.query("UPDATE users SET permissions = '{view_today,edit_today,view_past}' WHERE username = 'patients_village'");
      await client.query(migration);
      expect(await perms('patients_village')).toEqual(['view_today', 'edit_today', 'view_past']);
      await client.query("INSERT INTO users (username) VALUES ('fresh_village')");
      expect(await perms('fresh_village')).toEqual(['view_today', 'edit_today', 'view_past']);
    } finally {
      await client.query('ROLLBACK');
    }
  });

  test('an admin creates, changes and removes screening-day accounts', async () => {
    // Screening days from today on: an account for a day already past can no longer sign in.
    const dayAfter = (days) => { const d = new Date(`${today}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
    const [day0, day1, day2] = [today, dayAfter(1), dayAfter(2)];
    const created = await as('admin', 'post', '/accounts').send({ username: 'dec13village', password: 'ilovebtb', screening_date: day0 });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ username: 'dec13village', role: 'user', screening_date: day0, is_active: true,
      permissions: ['view_today', 'edit_today', 'view_past'] });
    // Permissions chosen when making it; what a permission needs is ticked too.
    const chosen = await as('admin', 'post', '/accounts').send({ username: 'dec14village', password: 'ilovebtb', screening_date: day1,
      permissions: ['edit_past', 'analytics'] });
    expect(chosen.body.permissions).toEqual(['view_today', 'edit_today', 'view_past', 'view_past_visits', 'edit_past', 'analytics']);
    expect((await as('admin', 'post', '/accounts').send({ username: 'dec15village', password: 'ilovebtb', screening_date: day2,
      permissions: 'analytics' })).status).toBe(400);
    expect((await as('admin', 'put', `/accounts/${chosen.body.id}`).send({ permissions: [] })).body.permissions).toEqual([]);
    expect((await as('admin', 'put', `/accounts/${chosen.body.id}`).send({ permissions: 'all' })).status).toBe(400);
    expect((await as('admin', 'delete', `/accounts/${chosen.body.id}`)).status).toBe(200);
    expect((await as('admin', 'post', '/accounts').send({ username: 'DEC13village', password: 'ilovebtb', screening_date: day0 })).status).toBe(409);
    expect((await as('admin', 'post', '/accounts').send({ username: 'bad name', password: 'ilovebtb', screening_date: day0 })).status).toBe(400);
    expect((await as('user', 'post', '/accounts').send({ username: 'sneaky', password: 'ilovebtb', screening_date: day0 })).status).toBe(403);

    const login = await request(app).post('/auth/login').send({ username: 'dec13village', password: 'ilovebtb' });
    expect(login.body.user.screening_date).toBe(day0);
    expect(login.body.user.permissions).toEqual(['view_today', 'edit_today', 'view_past']);

    const id = created.body.id;
    expect((await as('admin', 'put', `/accounts/${id}`).send({ screening_date: day1 })).body.screening_date).toBe(day1);
    expect((await as('admin', 'put', `/accounts/${id}`).send({ is_active: false })).body.is_active).toBe(false);
    expect((await request(app).post('/auth/login').send({ username: 'dec13village', password: 'ilovebtb' })).status).toBe(403);

    // The fixed accounts are not changed here.
    const adminId = (await client.query("SELECT id FROM users WHERE username='admin'")).rows[0].id;
    expect((await as('admin', 'put', `/accounts/${adminId}`).send({ is_active: false })).status).toBe(404);

    expect((await as('admin', 'delete', `/accounts/${id}`)).body).toEqual({ id, deleted: true });
    const usedId = (await client.query("SELECT id FROM users WHERE username='today_village'")).rows[0].id;
    await client.query('INSERT INTO audit VALUES ($1)', [usedId]);
    expect((await as('admin', 'delete', `/accounts/${usedId}`)).body).toEqual({ id: usedId, deleted: false, disabled: true });
    expect((await client.query('SELECT is_active FROM users WHERE id=$1', [usedId])).rows[0].is_active).toBe(false);
  });

  test('admins change form choices; everyone reads them; built-in choices can be restored', async () => {
    const before = (await as('user', 'get', '/form-options')).body;
    expect(before.snellen.customized).toBe(false);
    expect(before.snellen.items[0]).toEqual({ id: '6/3', label: '6/3' });
    expect((await as('admin', 'put', '/form-options/snellen').send({ items: [{ label: '20/20' }] })).status).toBe(400);
    expect(before.sticker_colours.items.find(item => item.id === 'light_blue')).toEqual({ id: 'light_blue', label: 'Light blue', colour: '#8ccbf2' });
    expect((await as('user', 'put', '/form-options/snellen').send({ items: [{ id: '6/6', label: '6/6' }] })).status).toBe(403);
    expect((await as('admin', 'put', '/form-options/snellen').send({ items: [{ label: 'six' }] })).status).toBe(400);
    expect((await as('admin', 'put', '/form-options/snellen').send({ items: [{ label: '6/6' }, { label: '6 / 6' }] })).status).toBe(400);
    expect((await as('admin', 'put', '/form-options/nope').send({ items: [{ label: 'x' }] })).status).toBe(404);
    const saved = await as('admin', 'put', '/form-options/snellen').send({ items: [{ label: '6 / 7.5' }, { label: '6/6' }] });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ customized: true, last_updated_by: 'admin', items: [{ id: '6/7.5', label: '6/7.5' }, { id: '6/6', label: '6/6' }] });
    const conditions = await as('admin', 'put', '/form-options/consultation_conditions')
      .send({ items: [{ id: 'diabetes', label: 'Diabetes (type 1 or 2)' }, { id: 'kidney', label: 'Kidney disease' }] });
    expect(conditions.status).toBe(200);
    expect((await as('admin', 'put', '/form-options/consultation_conditions').send({ items: [{ id: 'Bad Id', label: 'X' }] })).status).toBe(400);
    expect(await require('../utils/consultationConditions').validConditions(['kidney'])).toBe(true);
    expect(await require('../utils/consultationConditions').validConditions(['hypertension'])).toBe(false);
    expect((await as('admin', 'delete', '/form-options/snellen')).body.customized).toBe(false);
  });
});
