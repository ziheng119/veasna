// One-time setup of the online demo's hosted database (docs/cloud-demo.md). Never used by the
// clinic host. Run it once against a new, empty database:
//   DATABASE_URL=... TZ=Asia/Phnom_Penh node scripts/cloudDemoSetup.js
// It does what the README's new-database steps do on a clinic host:
//   1. sets the database's time zone to TZ, so NOW() stamps records in clinic time;
//   2. loads db_setup.sql in one transaction;
//   3. creates the admin sign-in (scripts/setupAccounts.js);
//   4. loads the demo patients, visits and stock (scripts/seedDemo.js).
// db_setup.sql starts by dropping the VEASNA tables, so steps 2-4 are skipped when the database
// already has them: a second run only re-applies the time zone and never wipes data.
require('../config/env').loadEnv();

const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

async function prepareDatabase(url, timeZone) {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const known = await client.query('SELECT 1 FROM pg_timezone_names WHERE name = $1', [timeZone]);
    if (!known.rowCount) throw new Error(`PostgreSQL does not know the time zone "${timeZone}".`);
    // ALTER DATABASE takes no parameters, so format() quotes the name and value safely.
    const { rows } = await client.query(
      "SELECT format('ALTER DATABASE %I SET timezone TO %L', current_database(), $1::text) AS sql",
      [timeZone]);
    await client.query(rows[0].sql);

    const existing = await client.query("SELECT to_regclass('public.users') IS NOT NULL AS found");
    if (existing.rows[0].found) return false;

    const schema = fs.readFileSync(path.join(__dirname, '..', 'db_setup.sql'), 'utf8').replace(/\r\n/g, '\n');
    await client.query('BEGIN');
    try {
      await client.query(schema);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
    return true;
  } finally {
    await client.end();
  }
}

async function main() {
  const url = process.env.DATABASE_URL;
  const timeZone = process.env.TZ;
  if (!url) throw new Error('DATABASE_URL is not set.');
  if (!timeZone) throw new Error('TZ is not set. Use the clinic time zone, e.g. TZ=Asia/Phnom_Penh.');

  const created = await prepareDatabase(url, timeZone);
  console.log(`Database time zone: ${timeZone}`);
  if (!created) {
    console.log('VEASNA tables already exist: nothing loaded, no data changed.');
    return;
  }
  console.log('Tables created from db_setup.sql');

  // Loaded only now: config/db's pool opens its connections after the time zone is set.
  const db = require('../config/db');
  try {
    const { setupAccounts } = require('./setupAccounts');
    const { seedDemoData } = require('./seedDemo');
    const accounts = await setupAccounts();
    console.log(`Active accounts: ${accounts.map(account => account.username).join(', ')}`);
    const counts = await seedDemoData();
    console.log(`Demo data: ${counts.patients} patients, ${counts.todays_visits} visits today, ` +
      `${counts.pharmacy_items} pharmacy items`);
  } finally {
    await db.pool.end();
  }
}

main().catch((error) => {
  console.error(`Demo database setup failed: ${error.message}`);
  process.exitCode = 1;
});
