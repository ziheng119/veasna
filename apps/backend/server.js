// .env.development or .env.production (by mode), then the shared .env. See config/env.js.
const loadedEnv = require('./config/env').loadEnv();
// Refuse before importing DB, migrations, auto-discharge or mDNS on a paired spare.
require('./recovery/store').assertCanServe();
require('./middleware/asyncErrors');

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { createServer } = require('http');
const db = require('./config/db');
const { parseOrigins, createOriginCheck, lanAddresses } = require('./config/network');
const { startMdns, addressesFor } = require('./config/mdns');
const { backupStatus, scheduleBackups } = require('./utils/backup');
const { scheduleAutoDischarge } = require('./utils/autoDischarge');
const { attachRealtime, notifyListChanges } = require('./realtime');

const app = express();
app.set("etag", "strong");
// Behind a hosting proxy (the online demo), every request arrives from the proxy's address, so
// all devices would share one rate-limit budget. TRUST_PROXY is the number of proxies in front
// of the server (1 on Cloud Run); the clinic host is reached directly and leaves it unset.
const trustedProxies = Number(process.env.TRUST_PROXY);
if (Number.isInteger(trustedProxies) && trustedProxies > 0) app.set('trust proxy', trustedProxies);
const PORT = process.env.PORT || 3000;
const origins = parseOrigins(process.env.NEXT_PUBLIC_FRONTEND_URL);
const allowLanOrigins = process.env.ALLOW_LAN_ORIGINS === 'true';
const isAllowedOrigin = createOriginCheck({ origins, allowLan: allowLanOrigins });
const server = createServer(app);
const io = attachRealtime(server, { origins: isAllowedOrigin, secret: process.env.JWT_SECRET });

// Security middleware
app.use(helmet());

// CORS configuration (same origin rules as the Socket.IO live-update channel)
app.use(cors({
  origin: (origin, done) => done(null, isAllowedOrigin(origin)),
  credentials: true
}));

// Rate limiting. Each saved write makes every connected device reload its lists, so
// the per-device budget must cover that background traffic on a busy clinic day.
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: Number(process.env.API_RATE_LIMIT_MAX) || 5000,
  standardHeaders: true,
  legacyHeaders: false,
  message: 'Too many requests from this IP, please try again later.'
});
app.use('/api/', limiter);

const createAuthRateLimit = require('./middleware/authRateLimit');
app.use('/api/auth/', createAuthRateLimit());

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// API routes
const apiRoutes = require('./routes/api');
app.use('/api', notifyListChanges(io), apiRoutes);

const { hostClock } = require('./utils/hostClock');

// How other devices reach this host, for the web app's "Connect another device" page: the
// mDNS name (null when MDNS_NAME is empty) and this host's IPv4 address on the asking device's
// network. Left out behind a hosting proxy (the online demo), where those addresses mean nothing.
function networkInfo(req) {
  if (app.get('trust proxy')) return null;
  return { name: mdns ? mdns.hostname : null, addresses: addressesFor(req.socket.remoteAddress).ipv4 };
}

// Health check: reports database reachability so a client device can verify the
// whole path (LAN -> backend -> PostgreSQL) with one request.
app.get('/health', async (req, res) => {
  let database = 'ok';
  try {
    await db.query('SELECT 1');
  } catch {
    database = 'unreachable';
  }
  res.status(database === 'ok' ? 200 : 503).json({
    status: database === 'ok' ? 'OK' : 'DEGRADED',
    database,
    realtimeClients: io.engine.clientsCount,
    // The latest automatic backup under npm start (null until the first): at, file, and error if
    // the latest attempt failed.
    lastBackup: backupStatus(),
    timestamp: new Date().toISOString(),
    ...hostClock(),
    network: networkInfo(req),
  });
});

// 404 handler
app.use('*', (req, res) => {
  res.status(404).json({ message: 'Route not found' });
});

// PostgreSQL errors caused by the request's values rather than the server.
const CLIENT_DB_ERRORS = {
  '22P02': 'Invalid value in request', // e.g. text where a number is expected
  '22003': 'Number out of range',
  '22001': 'Value too long',
  '22007': 'Invalid date',
  '22008': 'Invalid date',
  '23503': 'A referenced record does not exist (it may have been deleted on another device)',
};

// Global error handler. Route handlers answer their own expected errors; this covers
// body parsing and errors forwarded from async handlers (middleware/asyncErrors.js).
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'Request body is not valid JSON' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ message: 'Request body is too large' });
  }
  if (CLIENT_DB_ERRORS[err.code]) {
    return res.status(400).json({ message: CLIENT_DB_ERRORS[err.code] });
  }
  console.error(err.stack);
  res.status(500).json({
    message: 'Something went wrong!',
    error: process.env.NODE_ENV === 'development' ? err.message : {}
  });
});

// Schema checks, in dependency order. Each is idempotent; a failure is logged and the
// remaining steps still run, matching earlier startup behaviour.
const { ensurePasswordColumn } = require('./routes/session');
const schema = require('./utils/ensureSchema');
const SCHEMA_STEPS = [
  ensurePasswordColumn,
  schema.ensurePharmacyNumericStock,
  schema.ensureVisitsCompleted,
  schema.ensureUserRole,
  schema.ensureVisitStations,
  schema.ensureSnellenFractions,
  schema.ensurePartialStationForms,
  schema.ensureGeneratedFaceId,
  schema.ensureSevaReferral,
  schema.ensureTbScreening,
  schema.ensureStationRouteHistory,
  schema.ensureConsultationConditions,
  schema.ensureReferralSignature,
  schema.ensureTbFlag,
  schema.ensurePrescriptions,
  schema.ensureDentalPharmacyStations,
  schema.ensureFamilies,
  schema.ensureDayAccountsAndFormOptions,
  schema.ensureGlassesAndStickerColour,
  schema.ensureSharedUserRetired,
  schema.ensureReferralDoctor,
  schema.ensureRegistrationRequestId,
  schema.ensurePharmacyDispenses,
  schema.ensureVisitIndexes,
  schema.ensureLocationsRemoved,
  schema.ensureAccountPermissions,
  schema.ensureNssf,
  schema.ensureTbObserved,
  schema.ensureEditableSevaReferrals,
  schema.ensureReferOptician,
  schema.ensureAutoDischarge,
  schema.ensurePatientNid,
  schema.ensureEyeCheckAtPartnerNgo,
  schema.ensureReopenedVisits,
  schema.ensureWithFamily,
  schema.ensureDrugUnits,
  schema.ensureAtRiskCard,
  schema.ensureDoctorNames,
  schema.ensureSecondBpReading,
  schema.ensureEstimatedBirthDate,
  schema.ensureSnellenMetres,
];

// A standalone host may start this service before PostgreSQL is accepting connections.
async function waitForDatabase({ attempts = 30, delayMs = 2000 } = {}) {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      await db.query('SELECT 1');
      return true;
    } catch (err) {
      console.warn(`Database not reachable (${err.message}); retry ${attempt}/${attempts} in ${delayMs / 1000}s`);
      await new Promise(resolve => setTimeout(resolve, delayMs));
    }
  }
  return false;
}

// Answers lookups for MDNS_NAME (e.g. veasna.local) while the server runs; null when off.
let mdns = null;

async function start() {
  if (!process.env.JWT_SECRET) console.error('JWT_SECRET is not set: logins and live updates will fail.');

  if (await waitForDatabase()) {
    for (const step of SCHEMA_STEPS) {
      await step().catch(err => console.error(`Migration warning (${step.name}):`, err.message));
    }
    // The clinic host (npm start) keeps regular copies of the database; development doesn't.
    if (loadedEnv.mode === 'production') {
      if (require('./recovery/store').enabled()) {
        require('./recovery/runtime').start().catch(async () => {
          await require('./recovery/store').updateStatus({ snapshotError: { at: new Date().toISOString(), message: 'Recovery startup failed; check configuration.' } }).catch(() => {});
          console.error('Recovery startup failed. Check admin Backups / recovery status; clinical saves remain available.');
        });
      } else scheduleBackups();
    }
    scheduleAutoDischarge();
  } else {
    // Still listen, so clients get a clear 503 from /health instead of connection refused.
    console.error('Database unreachable; starting without schema checks. Restart once PostgreSQL is running.');
  }

  // '::' accepts IPv4 and IPv6, so the IPv6 address a .local name gives out connects
  // at once. Falls back to IPv4 only on hosts with IPv6 turned off.
  const listen = host => new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(PORT, host, () => { server.off('error', reject); resolve(); });
  });
  await listen('::').catch(err => {
    if (err.code !== 'EAFNOSUPPORT' && err.code !== 'EADDRNOTAVAIL') throw err;
    return listen('0.0.0.0');
  });
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  console.log(`Server listening on port ${PORT} (all interfaces), ${loadedEnv.mode} settings from ` +
    (loadedEnv.files.length ? loadedEnv.files.join(' + ') : 'no .env files'));
  console.log(`  This host: http://localhost:${PORT}/health`);
  for (const address of lanAddresses()) console.log(`  LAN:       http://${address}:${PORT}/health`);
  mdns = startMdns(process.env.MDNS_NAME);
  if (mdns) console.log(`  Name:      http://${mdns.hostname}:${PORT}/health (web app: http://${mdns.hostname}:3001)`);
  const helpHost = mdns ? mdns.hostname : lanAddresses()[0];
  if (helpHost) {
    console.log('  Macs using Chrome: click Allow when asked about devices on local networks.');
    console.log(`  Help for connecting a device: http://${helpHost}:3001/connect`);
  }
  console.log(`Allowed frontend origins: ${origins.join(', ')}` +
    (allowLanOrigins ? ' (plus any private-network or .local origin)' : ''));
}

// Stop accepting connections and release database clients before exiting.
function shutdown(signal) {
  console.log(`${signal} received, shutting down`);
  setTimeout(() => process.exit(1), 5000).unref();
  if (mdns) mdns.close();
  require('./recovery/runtime').stop();
  io.close(() => db.pool.end().finally(() => process.exit(0)));
}

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled Rejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err);
  process.exit(1);
});

// Listen only when run directly (nodemon/node server.js) or via start(); tests import app.
function run() {
  start().catch(err => {
    console.error(err.code === 'EADDRINUSE'
      ? `Port ${PORT} is already in use. Stop the other backend instance or change PORT.`
      : `Backend failed to start: ${err.message}`);
    process.exit(1);
  });
}

if (require.main === module) run();

module.exports = app;
module.exports.run = run;
