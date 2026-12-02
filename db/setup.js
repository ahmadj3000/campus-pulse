// Creates the database (if allowed), applies schema.sql, then seed.sql.
// Usage: npm run db:setup
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const { config } = require('../src/db');

async function main() {
  const cfg = config();
  const dbName = process.env.DB_NAME || 'campus_pulse';
  const base = { ...cfg, multipleStatements: true };
  delete base.waitForConnections;
  delete base.connectionLimit;

  if (!process.env.DATABASE_URL) {
    const { database, ...noDb } = base;
    const admin = await mysql.createConnection(noDb);
    await admin.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4`);
    await admin.end();
  }

  const conn = await mysql.createConnection(base);
  for (const file of ['schema.sql', 'seed.sql']) {
    const sql = fs.readFileSync(path.join(__dirname, file), 'utf8');
    await conn.query(sql);
    console.log(`Applied ${file}`);
  }
  await conn.end();
  console.log('Database ready.');
}

main().catch((err) => {
  console.error('Database setup failed:', err.message);
  process.exit(1);
});
