// config/db.js

const { Pool, types } = require('pg');
const bcrypt = require('bcrypt');

// Return DATE columns as plain 'YYYY-MM-DD' strings. The default parser builds a JS Date at
// local midnight, which shifts the day when serialized to UTC (e.g. dates of birth one day early).
types.setTypeParser(types.builtins.DATE, (value) => value);

// A hosted database (the online demo, docs/cloud-demo.md) is given as one DATABASE_URL, which
// carries its own SSL settings. The clinic host leaves it unset and uses the DB_* settings.
// Unset DB_* fields fall back to the PG* environment variables, then to pg's defaults.
const connection = process.env.DATABASE_URL
  ? { connectionString: process.env.DATABASE_URL }
  : {
    user: process.env.DB_USER,
    host: process.env.DB_HOST,
    database: process.env.DB_NAME,
    password: process.env.DB_PASSWORD,
    port: process.env.DB_PORT,
  };

const pool = new Pool({
  ...connection,
  // --- Connection Pool Settings ---
  // Set the maximum number of clients in the pool.
  // This is important for handling concurrent connections.
  // We're setting it to 20 to handle the expected 15+ simultaneous users.
  max: 20,
  // Time in milliseconds to wait for a client from the pool before timing out.
  idleTimeoutMillis: 30000,
  // Time in milliseconds to wait for a free connection. When many devices reload at once (every
  // save tells every device to), requests queue briefly for one instead of failing with 500.
  connectionTimeoutMillis: 10000,
});

// Test database connection
const testConnection = async () => {
  try {
    const client = await pool.connect();
    console.log('Database connected successfully');
    client.release();
    return true;
  } catch (error) {
    console.error('Database connection failed:', error.message);
    return false;
  }
};

// Handle pool errors
pool.on('error', (err) => {
  console.error('Unexpected error on idle client', err);
});

// Function to hash passwords before saving to the database
const hashPassword = async (password) => {
  const saltRounds = 10;
  const hashedPassword = await bcrypt.hash(password, saltRounds);
  return hashedPassword;
};

// Function to compare a submitted password with the stored hash
const comparePassword = async (password, hashedPassword) => {
  return await bcrypt.compare(password, hashedPassword);
};

// Exporting the query function to be used by the API routes
module.exports = {
  query: (text, params) => pool.query(text, params),
  hashPassword,
  comparePassword,
  testConnection,
  pool,
};
