const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { pool } = require('../db');
const { str, isAubStudentEmail } = require('../lib/validate');
const { issueCode, checkCode, CODE_TTL_MINUTES } = require('../lib/verification');

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: process.env.NODE_ENV === 'production' ? 30 : 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Try again in a few minutes.' },
});

function startSession(req, user) {
  return new Promise((resolve, reject) => {
    // regenerate the session id on login to prevent session fixation
    req.session.regenerate((err) => {
      if (err) return reject(err);
      req.session.user = { id: user.id, name: user.name, email: user.email, role: user.role };
      req.session.save((err2) => (err2 ? reject(err2) : resolve()));
    });
  });
}

router.post('/register', loginLimiter, async (req, res, next) => {
  try {
    const name = str(req.body.name, { min: 2, max: 80 });
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';

    const errors = {};
    if (!name) errors.name = 'Name must be 2–80 characters.';
    if (!isAubStudentEmail(email)) errors.email = 'Use your AUB student email, e.g. abc12@mail.aub.edu.';
    if (password.length < 8 || password.length > 72) errors.password = 'Password must be 8–72 characters.';
    if (Object.keys(errors).length) return res.status(400).json({ error: 'Please fix the highlighted fields.', fields: errors });

    const [existing] = await pool.query('SELECT id, email_verified FROM users WHERE email = ?', [email]);
    if (existing.length && existing[0].email_verified) {
      return res.status(409).json({ error: 'An account with that email already exists.', fields: { email: 'Email already registered.' } });
    }

    const hash = await bcrypt.hash(password, 12);
    let userId;
    if (existing.length) {
      // An unverified sign-up has no claim on the address: whoever can read the inbox wins.
      userId = existing[0].id;
      await pool.query('UPDATE users SET name = ?, password_hash = ? WHERE id = ?', [name, hash, userId]);
    } else {
      const [result] = await pool.query(
        "INSERT INTO users (name, email, password_hash, role, email_verified) VALUES (?, ?, ?, 'user', 0)",
        [name, email, hash]
      );
      userId = result.insertId;
    }

    // Account is created but NOT signed in until the emailed code is verified.
    const { devCode } = await issueCode({ id: userId, name, email });
    res.status(202).json({
      needsVerification: true,
      email,
      message: `We sent a 6-digit code to ${email}. It expires in ${CODE_TTL_MINUTES} minutes.`,
      devCode,
    });
  } catch (err) {
    if (err.status === 429) return res.status(429).json({ error: err.message, retryAfter: err.retryAfter });
    next(err);
  }
});

// Confirm the emailed code: marks the email verified and signs the user in.
router.post('/verify', loginLimiter, async (req, res, next) => {
  try {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const code = typeof req.body.code === 'string' ? req.body.code.trim() : '';
    if (!email || !/^[0-9]{6}$/.test(code)) return res.status(400).json({ error: 'Enter the 6-digit code from your email.' });

    const [rows] = await pool.query('SELECT * FROM users WHERE email = ?', [email]);
    const user = rows[0];
    if (!user) return res.status(400).json({ error: 'No pending sign-up for that email.' });
    if (user.email_verified) return res.status(400).json({ error: 'This email is already verified. Please sign in.' });

    const result = await checkCode(user.id, code);
    if (!result.ok) return res.status(result.status).json({ error: result.error });

    await pool.query('UPDATE users SET email_verified = 1 WHERE id = ?', [user.id]);
    await startSession(req, user);
    res.json({ user: req.session.user });
  } catch (err) {
    next(err);
  }
});

// Send a new code (60-second cooldown).
router.post('/resend', loginLimiter, async (req, res, next) => {
  try {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const [rows] = await pool.query('SELECT id, name, email, email_verified FROM users WHERE email = ?', [email]);
    const user = rows[0];
    if (!user || user.email_verified) return res.status(400).json({ error: 'No pending sign-up for that email.' });
    const { devCode } = await issueCode(user);
    res.status(202).json({ message: `A new code was sent to ${email}.`, devCode });
  } catch (err) {
    if (err.status === 429) return res.status(429).json({ error: err.message, retryAfter: err.retryAfter });
    next(err);
  }
});

router.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    if (!email || !password) return res.status(400).json({ error: 'Email and password are required.' });

    const [rows] = await pool.query('SELECT * FROM users WHERE email = ?', [email]);
    const user = rows[0];
    // same message whether the email or the password is wrong
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    if (!user.email_verified) {
      return res.status(403).json({ error: 'Please verify your email first.', needsVerification: true, email: user.email });
    }
    await startSession(req, user);
    res.json({ user: req.session.user });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', (req, res, next) => {
  req.session.destroy((err) => {
    if (err) return next(err);
    res.clearCookie('cp.sid');
    res.json({ ok: true });
  });
});

router.get('/me', (req, res) => {
  res.json({ user: (req.session && req.session.user) || null });
});

module.exports = router;
