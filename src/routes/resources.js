const express = require('express');
const { pool } = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { intId, str, cleanComment } = require('../lib/validate');
const {
  CATEGORIES, REPORT_TTL_MINUTES, DUPLICATE_WINDOW_MINUTES, isValidCategory, getCondition,
} = require('../lib/catalog');
const { estimate } = require('../lib/estimate');
const {
  resourcesWithEstimates, reportsForResource, activeReportsByResource, normalizeResource,
} = require('../lib/data');

const router = express.Router();

function viewer(req) {
  return (req.session && req.session.user) || null;
}

function publicReport(r, user) {
  return {
    id: r.id,
    condition: r.condition_code,
    comment: r.comment,
    author: r.author,
    createdAt: r.created_at,
    ageMinutes: Math.floor(r.age_seconds / 60),
    expired: r.age_seconds / 60 > REPORT_TTL_MINUTES,
    hidden: r.is_hidden,
    confirms: r.confirms,
    disputes: r.disputes,
    myVote: r.my_vote || null,
    isMine: !!user && r.user_id === user.id,
  };
}

// ---------- Directory (spec 3) ----------
router.get('/', async (req, res, next) => {
  try {
    const user = viewer(req);
    const includeInactive = req.query.all === '1' && user && user.role === 'admin';
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase().slice(0, 80) : '';
    const category = typeof req.query.category === 'string' ? req.query.category : '';
    const building = typeof req.query.building === 'string' ? req.query.building : '';

    if (category && !isValidCategory(category)) return res.status(400).json({ error: 'Unknown category.' });

    let items = await resourcesWithEstimates({ includeInactive });
    if (q) items = items.filter(({ resource }) => resource.name.toLowerCase().includes(q));
    if (category) items = items.filter(({ resource }) => resource.category === category);
    if (building) items = items.filter(({ resource }) => resource.building === building);

    res.json({ resources: items.map(({ resource, estimate: est }) => ({ ...resource, estimate: est })) });
  } catch (err) {
    next(err);
  }
});

// ---------- Details (spec 4) ----------
router.get('/:id', async (req, res, next) => {
  try {
    const id = intId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid resource id.' });
    const user = viewer(req);
    const isAdmin = user && user.role === 'admin';

    const [rows] = await pool.query('SELECT * FROM resources WHERE id = ?', [id]);
    if (!rows.length || (!rows[0].is_active && !isAdmin)) return res.status(404).json({ error: 'Resource not found.' });
    const resource = normalizeResource(rows[0]);

    const history = await reportsForResource(id, user && user.id, { includeHidden: isAdmin });
    const active = history.filter((r) => !r.is_hidden && r.age_seconds / 60 <= REPORT_TTL_MINUTES);
    const est = estimate(resource.category, active);

    let cooldownMinutes = 0;
    if (user) {
      const [recent] = await pool.query(
        `SELECT TIMESTAMPDIFF(SECOND, created_at, UTC_TIMESTAMP()) AS age FROM reports
         WHERE user_id = ? AND resource_id = ? AND created_at > UTC_TIMESTAMP() - INTERVAL ? MINUTE
         ORDER BY created_at DESC LIMIT 1`,
        [user.id, id, DUPLICATE_WINDOW_MINUTES]
      );
      if (recent.length) cooldownMinutes = Math.ceil((DUPLICATE_WINDOW_MINUTES * 60 - Number(recent[0].age)) / 60);
    }

    res.json({
      resource,
      estimate: est,
      conditions: CATEGORIES[resource.category].conditions,
      activeReports: active.map((r) => publicReport(r, user)),
      history: history.map((r) => publicReport(r, user)),
      cooldownMinutes,
      // reporters can't vote on reports of a resource they currently have an active report on
      viewerHasActiveReport: !!user && active.some((r) => r.user_id === user.id),
    });
  } catch (err) {
    next(err);
  }
});

// ---------- Submit observation (spec 5) ----------
router.post('/:id/reports', requireAuth, async (req, res, next) => {
  const id = intId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid resource id.' });
  const user = req.session.user;

  const comment = cleanComment(req.body.comment);
  if (comment === undefined) return res.status(400).json({ error: 'Comment must be text of at most 280 characters.' });

  const conn = await pool.getConnection();
  try {
    const [rows] = await conn.query('SELECT * FROM resources WHERE id = ?', [id]);
    const resource = rows[0];
    if (!resource) return res.status(404).json({ error: 'Resource not found.' });
    if (!resource.is_active) return res.status(400).json({ error: 'This resource is inactive and cannot receive reports.' });

    const condition = getCondition(resource.category, req.body.condition);
    if (!condition) {
      return res.status(400).json({
        error: `Invalid condition for a ${CATEGORIES[resource.category].label.toLowerCase()}.`,
        allowed: CATEGORIES[resource.category].conditions.map((c) => c.code),
      });
    }

    await conn.beginTransaction();
    // Lock the user's row so two simultaneous submissions can't both pass the duplicate check.
    await conn.query('SELECT id FROM users WHERE id = ? FOR UPDATE', [user.id]);
    const [dupes] = await conn.query(
      `SELECT TIMESTAMPDIFF(SECOND, created_at, UTC_TIMESTAMP()) AS age FROM reports
       WHERE user_id = ? AND resource_id = ? AND created_at > UTC_TIMESTAMP() - INTERVAL ? MINUTE
       ORDER BY created_at DESC LIMIT 1`,
      [user.id, id, DUPLICATE_WINDOW_MINUTES]
    );
    if (dupes.length) {
      await conn.rollback();
      const wait = Math.ceil((DUPLICATE_WINDOW_MINUTES * 60 - Number(dupes[0].age)) / 60);
      return res.status(429).json({
        error: `You already reported this resource recently. Try again in ${wait} minute(s).`,
        cooldownMinutes: wait,
      });
    }

    const [result] = await conn.query(
      'INSERT INTO reports (user_id, resource_id, condition_code, comment, created_at) VALUES (?, ?, ?, ?, UTC_TIMESTAMP())',
      [user.id, id, condition.code, comment]
    );
    await conn.commit();

    const reports = await activeReportsByResource([id]);
    res.status(201).json({
      reportId: result.insertId,
      estimate: estimate(resource.category, reports.get(id)),
    });
  } catch (err) {
    try { await conn.rollback(); } catch (_) { /* ignore */ }
    next(err);
  } finally {
    conn.release();
  }
});

// ---------- Admin: create / edit / (de)activate (spec 10) ----------
function parseResourceBody(body) {
  const errors = {};
  const name = str(body.name, { min: 2, max: 120 });
  const category = body.category;
  const building = str(body.building, { min: 2, max: 80 });
  const description = body.description === undefined ? '' : str(body.description, { max: 500 });
  let capacity = null;
  if (body.capacity !== undefined && body.capacity !== null && body.capacity !== '') {
    capacity = Number(body.capacity);
    if (!Number.isInteger(capacity) || capacity < 0 || capacity > 5000) errors.capacity = 'Capacity must be a whole number 0–5000.';
  }
  let features = Array.isArray(body.features) ? body.features : String(body.features || '').split(',');
  features = features.map((f) => String(f).trim()).filter(Boolean);

  if (!name) errors.name = 'Name must be 2–120 characters.';
  if (!isValidCategory(category)) errors.category = 'Choose a valid category.';
  if (!building) errors.building = 'Building is required.';
  if (description === null) errors.description = 'Description must be at most 500 characters.';
  if (isValidCategory(category)) {
    const allowed = Object.keys(CATEGORIES[category].features);
    const bad = features.filter((f) => !allowed.includes(f));
    if (bad.length) errors.features = `Invalid features for this category: ${bad.join(', ')}`;
  }
  const is_active = body.is_active === undefined ? true : !!body.is_active;
  return { errors, value: { name, category, building, description: description || '', capacity, features: features.join(','), is_active } };
}

router.post('/', requireAdmin, async (req, res, next) => {
  try {
    const { errors, value } = parseResourceBody(req.body);
    if (Object.keys(errors).length) return res.status(400).json({ error: 'Please fix the highlighted fields.', fields: errors });
    const [result] = await pool.query(
      'INSERT INTO resources (name, category, building, description, capacity, features, is_active) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [value.name, value.category, value.building, value.description, value.capacity, value.features, value.is_active ? 1 : 0]
    );
    res.status(201).json({ id: result.insertId });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'A resource with that name already exists in this building.' });
    next(err);
  }
});

router.put('/:id', requireAdmin, async (req, res, next) => {
  try {
    const id = intId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid resource id.' });
    const { errors, value } = parseResourceBody(req.body);
    if (Object.keys(errors).length) return res.status(400).json({ error: 'Please fix the highlighted fields.', fields: errors });
    const [result] = await pool.query(
      'UPDATE resources SET name=?, category=?, building=?, description=?, capacity=?, features=?, is_active=? WHERE id=?',
      [value.name, value.category, value.building, value.description, value.capacity, value.features, value.is_active ? 1 : 0, id]
    );
    if (!result.affectedRows) return res.status(404).json({ error: 'Resource not found.' });
    res.json({ ok: true });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'A resource with that name already exists in this building.' });
    next(err);
  }
});

router.patch('/:id/active', requireAdmin, async (req, res, next) => {
  try {
    const id = intId(req.params.id);
    if (!id || typeof req.body.is_active !== 'boolean') return res.status(400).json({ error: 'Send { "is_active": true|false }.' });
    const [result] = await pool.query('UPDATE resources SET is_active = ? WHERE id = ?', [req.body.is_active ? 1 : 0, id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Resource not found.' });
    res.json({ ok: true, is_active: req.body.is_active });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
