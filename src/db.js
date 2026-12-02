const mysql = require('mysql2/promise');

function config() {
  const base = {
    // MySQL 8 default auth (caching_sha2_password) needs this on non-TLS local connections
    allowPublicKeyRetrieval: true,
    waitForConnections: true,
    connectionLimit: 10,
    timezone: 'Z', // all DATETIMEs are UTC
    dateStrings: false,
  };
  const ssl = process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined;
  if (process.env.DATABASE_URL) {
    return { ...base, uri: process.env.DATABASE_URL, ssl };
  }
  return {
    ...base,
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'campus_pulse',
    ssl,
  };
}

const pool = mysql.createPool(config());

module.exports = { pool, config };
