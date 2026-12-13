// Migration 044 against real PostgreSQL temp tables: a Snellen list saved in feet goes back to the
// built-in metres list; readings recorded on visits are never changed.
// Run with RUN_DB_TESTS=1 and a configured apps/backend/.env.
const { Client } = require('pg');
const path = require('path');
const fs = require('fs');

(process.env.RUN_DB_TESTS === '1' ? describe : describe.skip)('Snellen metres migration', () => {
  let client;
  const migrate = () => client.query(fs.readFileSync(path.join(__dirname, '../migrations/044_snellen_metres.sql'), 'utf8'));

  beforeAll(async () => {
    require('dotenv').config({ path: path.join(__dirname, '../.env') });
    client = new Client({ host: process.env.DB_HOST, port: process.env.DB_PORT, database: process.env.DB_NAME,
      user: process.env.DB_USER, password: process.env.DB_PASSWORD, connectionTimeoutMillis: 3000 });
    await client.connect();
    await client.query(`SET search_path TO pg_temp;
      CREATE TEMP TABLE form_options (list_key VARCHAR(40) PRIMARY KEY, items JSONB NOT NULL);
      CREATE TEMP TABLE seva (visit_id INT PRIMARY KEY, left_without_pinhole_new VARCHAR(15));
      INSERT INTO seva VALUES (1, '20/40'), (2, '6/12');`);
  });
  afterAll(async () => { if (client) await client.end(); });

  const savedKeys = async () => (await client.query('SELECT list_key FROM form_options ORDER BY list_key')).rows.map(r => r.list_key);

  test('a saved list in feet is removed once; a metres list and other lists stay', async () => {
    await client.query(`INSERT INTO form_options VALUES
      ('snellen', '[{"id":"20/20","label":"20/20"},{"id":"6/6","label":"6/6"}]'),
      ('referral_doctors', '[{"id":"Dr A","label":"Dr A"}]')`);
    await migrate();
    expect(await savedKeys()).toEqual(['referral_doctors']);
    await client.query(`INSERT INTO form_options VALUES ('snellen', '[{"id":"6/5","label":"6/5"}]')`);
    await migrate();
    expect(await savedKeys()).toEqual(['referral_doctors', 'snellen']);
  });

  test('readings recorded on visits are left exactly as they were', async () => {
    await migrate();
    expect((await client.query('SELECT * FROM seva ORDER BY visit_id')).rows)
      .toEqual([{ visit_id: 1, left_without_pinhole_new: '20/40' }, { visit_id: 2, left_without_pinhole_new: '6/12' }]);
  });
});
