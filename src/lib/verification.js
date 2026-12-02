// One-time email verification codes for sign-up.
const crypto = require('crypto');
const { pool } = require('../db');
const { sendVerificationCode, transport } = require('./mailer');

const CODE_TTL_MINUTES = 10;
const MAX_ATTEMPTS = 5;
const RESEND_COOLDOWN_SECONDS = 60;

const hash = (code) => crypto.createHash('sha256').update(String(code)).digest('hex');

/** Create a fresh 6-digit code (replacing older ones), queue the email, and return info for the response. */
async function issueCode(user) {
  const [recent] = await pool.query(
    `SELECT TIMESTAMPDIFF(SECOND, created_at, UTC_TIMESTAMP()) AS age FROM email_codes
     WHERE user_id = ? ORDER BY created_at DESC LIMIT 1`,
    [user.id]
  );
  if (recent.length && Number(recent[0].age) < RESEND_COOLDOWN_SECONDS) {
    const wait = RESEND_COOLDOWN_SECONDS - Number(recent[0].age);
    const err = new Error(`Please wait ${wait} seconds before requesting another code.`);
    err.status = 429;
    err.retryAfter = wait;
    throw err;
  }

  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  await pool.query('DELETE FROM email_codes WHERE user_id = ?', [user.id]);
  await pool.query(
    `INSERT INTO email_codes (user_id, code_hash, expires_at, created_at)
     VALUES (?, ?, UTC_TIMESTAMP() + INTERVAL ? MINUTE, UTC_TIMESTAMP())`,
    [user.id, hash(code), CODE_TTL_MINUTES]
  );
  await sendVerificationCode({ to: user.email, name: user.name, code });

  // Only for local development/tests: expose the code when no real email transport is configured.
  const devCode = transport === 'console' && process.env.NODE_ENV !== 'production' ? code : undefined;
  return { devCode };
}

/** Check a submitted code. Returns { ok } or { ok:false, status, error }. */
async function checkCode(userId, submitted) {
  const [rows] = await pool.query(
    `SELECT id, code_hash, attempts, consumed_at, expires_at < UTC_TIMESTAMP() AS expired
     FROM email_codes WHERE user_id = ? ORDER BY created_at DESC LIMIT 1`,
    [userId]
  );
  const row = rows[0];
  if (!row || row.consumed_at) return { ok: false, status: 400, error: 'No active code. Request a new one.' };
  if (row.expired) return { ok: false, status: 400, error: 'This code has expired. Request a new one.' };
  if (row.attempts >= MAX_ATTEMPTS) return { ok: false, status: 429, error: 'Too many wrong attempts. Request a new code.' };

  const a = Buffer.from(hash(submitted), 'hex');
  const b = Buffer.from(row.code_hash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    await pool.query('UPDATE email_codes SET attempts = attempts + 1 WHERE id = ?', [row.id]);
    const left = MAX_ATTEMPTS - row.attempts - 1;
    return { ok: false, status: 400, error: left > 0 ? `Incorrect code. ${left} attempt(s) left.` : 'Too many wrong attempts. Request a new code.' };
  }
  await pool.query('UPDATE email_codes SET consumed_at = UTC_TIMESTAMP() WHERE id = ?', [row.id]);
  return { ok: true };
}

module.exports = { issueCode, checkCode, CODE_TTL_MINUTES, RESEND_COOLDOWN_SECONDS };
