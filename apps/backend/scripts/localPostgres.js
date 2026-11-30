// Manage an optional project-local cluster; never operates on the system PostgreSQL service.
require('../config/env').loadEnv();
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const action = process.argv[2];
const root = path.resolve(__dirname, '../../..');
const directory = path.join(root, '.local-postgres');
const data = path.join(directory, 'data');
const executable = process.platform === 'win32' ? 'pg_ctl.exe' : 'pg_ctl';
const pgCtl = process.env.PG_BIN ? path.join(process.env.PG_BIN, executable) : executable;

function main() {
  if (!['start', 'stop', 'status'].includes(action)) {
    throw new Error('Use npm run db:start, db:stop or db:status.');
  }
  if (!fs.existsSync(path.join(data, 'PG_VERSION'))) {
    throw new Error('No project-local PostgreSQL cluster at .local-postgres/data. See apps/backend/README.md.');
  }
  const status = spawnSync(pgCtl, ['-D', data, 'status'], { encoding: 'utf8' });
  if (status.error) throw status.error;
  if (action === 'status') {
    process.stdout.write(status.stdout || status.stderr || 'Unable to check PostgreSQL status.\n');
    process.exitCode = status.status ?? 1;
    return;
  }
  if (![0, 3].includes(status.status)) {
    throw new Error(status.stderr || status.stdout || 'Unable to check PostgreSQL status.');
  }
  if ((action === 'start' && status.status === 0) || (action === 'stop' && status.status === 3)) {
    console.log(`Project-local PostgreSQL is already ${action === 'start' ? 'running' : 'stopped'}.`);
    return;
  }
  const args = action === 'start'
    ? ['-D', data, '-l', path.join(directory, 'postgres.log'), '-w', '-t', '30', 'start']
    : ['-D', data, '-m', 'fast', '-w', '-t', '30', 'stop'];
  const result = spawnSync(pgCtl, args, { stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}

try { main(); }
catch (error) {
  console.error(`Local PostgreSQL: ${error.message}`);
  process.exitCode = 1;
}
