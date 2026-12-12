// npm run clinic-stop / clinic-status: find and stop VEASNA server and web app instances on this
// host, including ones started from another terminal or in the background.
//
// Data is safe: every saved change is already committed in PostgreSQL, which this script never
// touches. The backend gets SIGTERM first, so it closes its database connections cleanly. Only a
// process that ignores that for several seconds is force-stopped; PostgreSQL then rolls back the
// one unfinished request, if any, and keeps everything that was already saved.
const { spawnSync } = require('child_process');

const isWindows = process.platform === 'win32';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Every process on the host: pid -> { pid, ppid, name, command }.
function processTable() {
  const table = new Map();
  if (isWindows) {
    const script = 'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine | ConvertTo-Json -Compress';
    const out = spawnSync('powershell.exe', ['-NoProfile', '-Command', script], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (out.error) throw out.error;
    for (const p of [].concat(JSON.parse(out.stdout || '[]'))) {
      table.set(p.ProcessId, { pid: p.ProcessId, ppid: p.ParentProcessId, name: p.Name || '', command: p.CommandLine || p.Name || '' });
    }
    return table;
  }
  const out = spawnSync('ps', ['-A', '-o', 'pid=,ppid=,command='], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (out.error) throw out.error;
  for (const line of out.stdout.split('\n')) {
    const match = line.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/);
    if (!match) continue;
    const command = match[3].trim();
    const name = command.split(/\s+/)[0].split('/').pop();
    table.set(Number(match[1]), { pid: Number(match[1]), ppid: Number(match[2]), name, command });
  }
  return table;
}

// pid -> port for every process listening on one of the ports.
function listeners(ports) {
  const found = new Map();
  if (isWindows) {
    const out = spawnSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8' });
    if (out.error) throw out.error;
    for (const line of out.stdout.split('\n')) {
      const cols = line.trim().split(/\s+/);
      if (cols[3] !== 'LISTENING') continue;
      const port = Number(cols[1].split(':').pop());
      if (ports.includes(port)) found.set(Number(cols[4]), port);
    }
    return found;
  }
  for (const port of ports) {
    const out = spawnSync('lsof', ['-nP', '-t', `-iTCP:${port}`, '-sTCP:LISTEN'], { encoding: 'utf8' });
    if (out.error) throw out.error;
    for (const pid of out.stdout.split('\n').filter(Boolean)) found.set(Number(pid), port);
  }
  return found;
}

const isNode = p => /^node(\.exe)?$/i.test(p.name) || /^next-server/.test(p.command);
// The concurrently process that `npm start`, `npm run clinic` or `npm run dev` runs. It restarts
// the server and web app when they exit, so it has to be stopped before them.
// Only the node process itself: the shells above it (`sh -c "... && concurrently ..."`) mention
// the same words.
const isSupervisor = p => isNode(p) && /[\\/]concurrently(\.js)?\b/.test(p.command) && /(start|dev):backend/.test(p.command);

function supervisorOf(pid, table) {
  for (let p = table.get(pid); p && p.ppid && p.pid !== p.ppid; p = table.get(p.ppid)) {
    if (isSupervisor(p)) return p;
  }
  return null;
}

// What is running: VEASNA processes to stop, and anything else holding the ports.
function scan(ports) {
  const table = processTable();
  const apps = [];
  const others = [];
  for (const [pid, port] of listeners(ports)) {
    const p = table.get(pid) || { pid, ppid: 0, name: '?', command: '?' };
    (isNode(p) ? apps : others).push({ ...p, port, supervisor: supervisorOf(pid, table) });
  }
  const supervisors = [...new Map(apps.filter(a => a.supervisor).map(a => [a.supervisor.pid, a.supervisor])).values()];
  return { apps, others, supervisors };
}

function signal(pids, force) {
  for (const pid of pids) {
    try {
      if (isWindows) {
        // Windows has no SIGTERM for console programs; /T also ends the process's children.
        spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
      } else {
        process.kill(pid, force ? 'SIGKILL' : 'SIGTERM');
      }
    } catch (error) {
      if (error.code !== 'ESRCH') throw error; // ESRCH: it already exited
    }
  }
}

async function waitUntilFree(ports, ms) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(250)) {
    if (scan(ports).apps.length === 0) return true;
  }
  return scan(ports).apps.length === 0;
}

function describe({ apps, others }) {
  for (const a of apps) {
    const started = a.supervisor ? ` (supervisor ${a.supervisor.pid})` : '';
    console.log(`  port ${a.port}: process ${a.pid}${started}  ${a.command.slice(0, 90)}`);
  }
  for (const o of others) {
    console.log(`  port ${o.port}: process ${o.pid} is not VEASNA (${o.name}); leaving it alone.`);
  }
}

async function run(action, ports) {
  const found = scan(ports);
  if (found.apps.length === 0) {
    console.log(`No VEASNA server or web app is running on ports ${ports.join(' or ')}.`);
    describe(found);
    return 0;
  }
  console.log(`VEASNA is running on this host:`);
  describe(found);
  if (action === 'status') {
    console.log('Stop it with: npm run clinic-stop');
    return 0;
  }

  // 1. End the supervisors outright. On SIGTERM concurrently passes the signal on but then
  //    restarts what exited (--restart-tries -1); it holds no data, so a hard stop is safe.
  signal(found.supervisors.map(s => s.pid), true);
  // 2. Ask the server and web app to stop. The backend closes its database connections, allowing
  //    itself 5 s before it exits on its own.
  signal(scan(ports).apps.map(a => a.pid));
  let free = await waitUntilFree(ports, 8000);
  // 3. Last resort for a process that ignored SIGTERM. Saved data is unaffected.
  if (!free) {
    const stuck = scan(ports).apps.map(a => a.pid);
    console.log(`Force-stopping ${stuck.join(', ')}, which did not stop when asked.`);
    signal(stuck, true);
    free = await waitUntilFree(ports, 3000);
  }
  if (!free) {
    console.error('Could not stop:');
    describe(scan(ports));
    return 1;
  }
  console.log(`Stopped. Ports ${ports.join(' and ')} are free; start again with npm run clinic.`);
  console.log('PostgreSQL is still running and all saved data is kept (npm run db:stop stops it).');
  return 0;
}

module.exports = { run };

if (require.main === module) {
  process.env.NODE_ENV = 'production';
  require('../config/env').loadEnv({ mode: 'production' });
  const action = process.argv[2];
  if (!['stop', 'status'].includes(action)) {
    console.error('Use npm run clinic-stop or npm run clinic-status.');
    process.exit(1);
  }
  // The backend's PORT (default 3000) and the web app's fixed port (apps/frontend/startProduction.js).
  const ports = [Number(process.env.PORT) || 3000, 3001];
  run(action, ports).then(code => { process.exitCode = code; }, error => {
    console.error(`clinic-${action}: ${error.message}`);
    process.exitCode = 1;
  });
}
