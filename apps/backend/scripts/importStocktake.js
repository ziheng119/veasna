// Loads a stock-take into the pharmacy: scripts/data/stocktake-2026-12.json by default.
//
//   node scripts/importStocktake.js [--file <json>] [--user <username>] [--remove "<name>;<name>"] [--replace] [--apply]
//
// Without --apply it only prints what it would do and changes nothing. With --apply it does it
// all in one transaction: everything or nothing.
//   - A drug not in the pharmacy is added with its unit and stock; a stock above 0 is also its
//     total stock level (the 100% mark).
//   - A drug already there (same name) takes the stock-take's count and unit, like a stock-take on
//     the inventory page: an empty total stock level is filled, one already set is kept. Refused
//     if the count is below what its pending prescriptions reserve.
//   - --remove deletes the named drugs (e.g. placeholders). Refused for a drug with prescriptions
//     or dispenses, so no record loses its drug.
//   - --replace deletes every drug in the pharmacy, cancelling its pending prescriptions first
//     (and taking Pharmacy off a visit's route when nothing is left for it there), then adds the
//     whole stock-take. Used for the online demo, to swap its sample drugs for the stock-take.
// Every change is recorded as made by --user (default: the first active admin).
// The database must already have migration 039 (start the app once on this version).
require('../config/env').loadEnv();

const fs = require('fs');
const path = require('path');
const { UNIT_IDS } = require('../utils/drugUnits');

const DEFAULT_FILE = path.join(__dirname, 'data', 'stocktake-2026-12.json');

// The stock-take's drugs, checked: unique names, known units, whole counts.
function loadStocktake(file = DEFAULT_FILE) {
  const { drugs } = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(drugs) || !drugs.length) throw new Error(`${file} has no drugs.`);
  const seen = new Set();
  for (const drug of drugs) {
    const name = typeof drug.drug_name === 'string' ? drug.drug_name.trim() : '';
    if (!name || name !== drug.drug_name) throw new Error(`Drug name missing or padded: ${JSON.stringify(drug.drug_name)}`);
    if (seen.has(name)) throw new Error(`${name} is listed twice.`);
    seen.add(name);
    if (!UNIT_IDS.includes(drug.unit)) throw new Error(`${name}: unit must be one of ${UNIT_IDS.join(', ')}.`);
    if (!Number.isInteger(drug.stock_count) || drug.stock_count < 0) throw new Error(`${name}: stock_count must be a whole number, 0 or more.`);
  }
  return drugs.map(({ drug_name, unit, stock_count }) => ({ drug_name, unit, stock_count }));
}

// Adds the stock-take's drugs that aren't in the pharmacy yet (the demo seed uses this).
async function insertStocktake(db, drugs, userId) {
  for (const drug of drugs) {
    await db.query(
      `INSERT INTO pharmacy (drug_name, stock_count, unit, total_stock_level, last_updated_by)
       VALUES ($1, $2, $3, NULLIF($2, 0), $4) ON CONFLICT (drug_name) DO NOTHING`,
      [drug.drug_name, drug.stock_count, drug.unit, userId]);
  }
}

function parseArgs(argv) {
  const args = { file: DEFAULT_FILE, user: null, remove: [], replace: false, apply: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--apply') args.apply = true;
    else if (arg === '--replace') args.replace = true;
    else if (arg === '--file') args.file = path.resolve(argv[++i]);
    else if (arg === '--user') args.user = argv[++i];
    else if (arg === '--remove') args.remove = argv[++i].split(';').map((name) => name.trim()).filter(Boolean);
    else throw new Error(`Unknown option ${arg}`);
  }
  return args;
}

async function hasUnitColumns(client) {
  const { rows } = await client.query(
    `SELECT COUNT(*)::int AS n FROM information_schema.columns
     WHERE table_name = 'pharmacy' AND column_name IN ('unit', 'total_stock_level')`);
  return rows[0].n === 2;
}

async function findUser(client, username) {
  const { rows } = username
    ? await client.query('SELECT id, username FROM users WHERE username = $1 AND is_active IS TRUE', [username])
    : await client.query("SELECT id, username FROM users WHERE role = 'admin' AND is_active IS TRUE ORDER BY id LIMIT 1");
  if (!rows.length) throw new Error(username ? `No active account named ${username}.` : 'No active admin account.');
  return rows[0];
}

// What the import would change, read with the drug rows locked.
async function planImport(client, drugs, { remove, replace }) {
  const { rows: existing } = await client.query(
    `SELECT p.id, p.drug_name, p.stock_count, p.unit, p.total_stock_level,
            (SELECT COALESCE(SUM(quantity), 0)::int FROM prescriptions WHERE drug_id = p.id AND status = 'pending') AS reserved,
            (SELECT COUNT(*)::int FROM prescriptions WHERE drug_id = p.id) AS prescriptions,
            (SELECT COUNT(*)::int FROM pharmacy_dispenses WHERE drug_id = p.id) AS dispenses
     FROM pharmacy p ORDER BY p.drug_name FOR UPDATE`);
  const byName = new Map(existing.map((row) => [row.drug_name, row]));
  const listed = new Set(drugs.map((drug) => drug.drug_name));
  const problems = [];

  // --replace starts from an empty pharmacy: every drug is removed, every stock-take drug added.
  const kept = replace ? new Map() : byName;
  const add = drugs.filter((drug) => !kept.has(drug.drug_name));
  const update = drugs.filter((drug) => kept.has(drug.drug_name)).map((drug) => {
    const row = kept.get(drug.drug_name);
    if (drug.stock_count < row.reserved) problems.push(`${drug.drug_name}: ${row.reserved} are reserved by pending prescriptions, more than the stock-take's ${drug.stock_count}.`);
    return { ...drug, row };
  });
  for (const name of remove) {
    const row = byName.get(name);
    if (!row) problems.push(`--remove ${name}: not in the pharmacy.`);
    else if (listed.has(name)) problems.push(`--remove ${name}: it is in the stock-take.`);
    else if (row.prescriptions || row.dispenses) problems.push(`--remove ${name}: it has prescriptions or dispenses; use --replace to cancel and remove.`);
  }
  if (replace && remove.length) problems.push('Use --replace or --remove, not both.');
  const removeRows = replace ? existing : existing.filter((row) => remove.includes(row.drug_name));
  const { rows: cancel } = await client.query(
    `SELECT id, visit_id, drug_name, quantity FROM prescriptions WHERE status = 'pending' AND drug_id = ANY($1::int[]) ORDER BY id`,
    [removeRows.map((row) => row.id)]);
  return { add, update, removeRows, cancel, problems };
}

function printPlan({ add, update, removeRows, cancel, problems }) {
  console.log(`Add ${add.length} drug(s):`);
  for (const d of add) console.log(`  + ${d.drug_name}: ${d.stock_count} ${d.unit}${d.stock_count ? '' : ' (no total stock level yet)'}`);
  console.log(`Update ${update.length} drug(s) already in the pharmacy:`);
  for (const d of update) {
    const level = d.row.total_stock_level ?? (d.stock_count > 0 ? `${d.stock_count} (filled now)` : 'not set');
    console.log(`  ~ ${d.drug_name}: ${d.row.stock_count} ${d.row.unit ?? '(no unit)'} -> ${d.stock_count} ${d.unit}; total stock level ${level}`);
  }
  console.log(`Remove ${removeRows.length} drug(s):`);
  for (const r of removeRows) console.log(`  - ${r.drug_name} (${r.stock_count}${r.unit ? ` ${r.unit}` : ''}, ${r.prescriptions} prescription(s))`);
  console.log(`Cancel ${cancel.length} pending prescription(s) of removed drugs:`);
  for (const p of cancel) console.log(`  x #${p.id} visit ${p.visit_id}: ${p.quantity} x ${p.drug_name}`);
  if (problems.length) {
    console.log('Problems (nothing will be changed):');
    for (const problem of problems) console.log(`  ! ${problem}`);
  }
}

async function applyPlan(client, { add, update, removeRows, cancel }, userId) {
  const { setStationNeeded } = require('../utils/stationRoute');
  for (const d of update) {
    await client.query(
      `UPDATE pharmacy SET stock_count = $1, unit = $2, total_stock_level = COALESCE(total_stock_level, NULLIF($1, 0)),
              last_updated_at = NOW(), last_updated_by = $3 WHERE id = $4`,
      [d.stock_count, d.unit, userId, d.row.id]);
  }
  for (const p of cancel) {
    await client.query(
      `UPDATE prescriptions SET status = 'cancelled', cancelled_by = $2, cancelled_at = NOW(), last_updated_by = $2, last_updated_at = NOW()
       WHERE id = $1`, [p.id, userId]);
  }
  // As when a prescription is cancelled in the app: Pharmacy comes off the route of a visit with
  // nothing left for it there (unless the patient is waiting at Pharmacy now).
  for (const visitId of new Set(cancel.map((p) => p.visit_id))) {
    const left = await client.query("SELECT 1 FROM prescriptions WHERE visit_id = $1 AND status <> 'cancelled' LIMIT 1", [visitId]);
    if (!left.rows.length) await setStationNeeded(client, visitId, 'pharmacy', false, userId);
  }
  if (removeRows.length) await client.query('DELETE FROM pharmacy WHERE id = ANY($1::int[])', [removeRows.map((row) => row.id)]);
  // After removing, so --replace can add back a drug with a removed one's name.
  await insertStocktake(client, add, userId);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const drugs = loadStocktake(args.file);
  const db = require('../config/db');
  const client = await db.pool.connect();
  try {
    if (!await hasUnitColumns(client)) {
      throw new Error('This database has no drug units yet (migration 039). Start the app once on this version, then run again.');
    }
    const user = await findUser(client, args.user);
    console.log(`${path.basename(args.file)}: ${drugs.length} drugs. Changes recorded as ${user.username}.`);
    await client.query('BEGIN');
    const plan = await planImport(client, drugs, args);
    printPlan(plan);
    if (plan.problems.length || !args.apply) {
      await client.query('ROLLBACK');
      console.log(plan.problems.length ? 'Not imported.' : 'Preview only: run again with --apply to import.');
      if (plan.problems.length) process.exitCode = 1;
      return;
    }
    await applyPlan(client, plan, user.id);
    await client.query('COMMIT');
    const { rows } = await client.query('SELECT COUNT(*)::int AS n FROM pharmacy');
    console.log(`Imported. The pharmacy now has ${rows[0].n} drugs.`);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
    await db.pool.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`Stock-take import failed: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = { loadStocktake, insertStocktake, DEFAULT_FILE };
