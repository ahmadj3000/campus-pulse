const express = require('express');
const { pool } = require('../db');
const { requireAdmin } = require('../middleware/auth');
const { intId, str } = require('../lib/validate');
const { CATEGORIES, isValidCategory } = require('../lib/catalog');
const { resourcesWithEstimates } = require('../lib/data');

const router = express.Router();

function viewer(req) {
  return (req.session && req.session.user) || null;
}

// ---------- Resource list with current estimates ----------
// Used by the admin panel (?all=1 includes inactive). TODO (Hussein): add ?q= name search and
// ?category= filtering for the directory (spec 3).
router.get('/', async (req, res, next) => {
  try {
    const user = viewer(req);
    const includeInactive = req.query.all === '1' && user && user.role === 'admin';
    const items = await resourcesWithEstimates({ includeInactive });
    res.json({ resources: items.map(({ resource, estimate: est }) => ({ ...resource, estimate: est })) });
  } catch (err) {
    next(err);
  }
});

// TODO (Hussein): GET /:id            resource details, estimate, active reports + history  (spec 4)
// TODO (Hussein): POST /:id/reports   submit an observation                                  (spec 5)
// See docs/TASKS.md for the exact request/response contract.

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
