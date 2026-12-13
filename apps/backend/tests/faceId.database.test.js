// The Face ID trigger (migration 007) against real PostgreSQL, in a schema of its own that is
// dropped afterwards. Run with RUN_DB_TESTS=1 and a configured apps/backend/.env.
const { Client } = require('pg');
const path = require('path');
const fs = require('fs');

(process.env.RUN_DB_TESTS === '1' ? describe : describe.skip)('Face ID', () => {
  const schema = `face_id_test_${process.pid}`;
  const migration = (file) => fs.readFileSync(path.join(__dirname, '../migrations', file), 'utf8');
  let client;

  beforeAll(async () => {
    require('dotenv').config({ path: path.join(__dirname, '../.env') });
    client = new Client({ host: process.env.DB_HOST, port: process.env.DB_PORT, database: process.env.DB_NAME,
      user: process.env.DB_USER, password: process.env.DB_PASSWORD, connectionTimeoutMillis: 3000 });
    await client.connect();
    await client.query(`CREATE SCHEMA ${schema}; SET search_path TO ${schema};
      CREATE TABLE patients (id INT PRIMARY KEY, english_name TEXT, khmer_name TEXT, date_of_birth DATE, face_id VARCHAR(40));`);
    // 007 runs before 043 at start-up, so it has to work without the column too.
    await client.query(migration('007_generated_face_id.sql'));
    await client.query(`INSERT INTO patients (id, english_name, khmer_name, date_of_birth) VALUES (1, 'Sok Dara', 'សុខ', '1990-03-07')`);
    await client.query(migration('043_estimated_date_of_birth.sql'));
    await client.query(migration('043_estimated_date_of_birth.sql'));
  });
  afterAll(async () => {
    if (!client) return;
    await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await client.end();
  });

  const faceId = async (id) => (await client.query('SELECT face_id FROM patients WHERE id = $1', [id])).rows[0].face_id;

  test('a real date of birth is part of the Face ID; an estimated one is left out', async () => {
    expect(await faceId(1)).toBe('SOKសុខ07031990');
    await client.query(`INSERT INTO patients (id, english_name, khmer_name, date_of_birth, date_of_birth_estimated)
      VALUES (2, 'Sok Dara', 'សុខ', '1981-01-01', TRUE)`);
    expect(await faceId(2)).toBe('SOKសុខ');
    await client.query(`UPDATE patients SET date_of_birth = '1981-05-02', date_of_birth_estimated = FALSE WHERE id = 2`);
    expect(await faceId(2)).toBe('SOKសុខ02051981');
  });

  test('running 007 again at start-up keeps an estimated date out', async () => {
    await client.query(`INSERT INTO patients (id, english_name, date_of_birth, date_of_birth_estimated) VALUES (3, 'Vanna', '1970-01-01', TRUE)`);
    await client.query(migration('007_generated_face_id.sql'));
    expect(await faceId(3)).toBe('VAN');
    expect(await faceId(1)).toBe('SOKសុខ07031990');
  });
});
