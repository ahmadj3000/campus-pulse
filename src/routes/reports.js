// Report moderation (spec 10). Voting (spec 8) is still to be built: see TODO below.
const express = require('express');
const { pool } = require('../db');
const { requireAdmin } = require('../middleware/auth');
const { intId } = require('../lib/validate');
const { REPORT_TTL_MINUTES, CATEGORIES } = require('../lib/catalog');
const { REPORT_SELECT, normalizeReport } = require('../lib/data');

const router = express.Router();

// TODO (Hussein): PUT /:id/vote and DELETE /:id/vote, community validation (spec 8).
// Rules and response shape are in docs/TASKS.md. Use ELIGIBLE_VOTE from lib/data.js when counting.

// ---------- Moderation (admin only) ----------
router.get('/', requireAdmin, async (req, res, next) => {
  try {
    const filter = req.query.filter; // 'hidden' | 'disputed' | undefined
    const [rows] = await pool.query(
      `${REPORT_SELECT.replace('SELECT r.id,', 'SELECT res.name AS resource_name, res.category, r.id,')}
       JOIN resources res ON res.id = r.resource_id
       ${filter === 'hidden' ? 'WHERE r.is_hidden = 1' : ''}
       GROUP BY r.id
       ${filter === 'disputed' ? 'HAVING disputes > 0' : ''}
       ORDER BY r.created_at DESC
       LIMIT 200`
    );
    res.json({
      reports: rows.map((r) => {
        const n = normalizeReport(r);
        const cond = (CATEGORIES[n.category].conditions.find((c) => c.code === n.condition_code) || {}).label;
        return {
          id: n.id,
          resourceId: n.resource_id,
          resourceName: n.resource_name,
          condition: cond || n.condition_code,
          comment: n.comment,
          author: n.author,
          ageMinutes: Math.floor(n.age_seconds / 60),
          expired: n.age_seconds / 60 > REPORT_TTL_MINUTES,
          hidden: n.is_hidden,
          confirms: n.confirms,
          disputes: n.disputes,
        };
      }),
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', requireAdmin, async (req, res, next) => {
  try {
    const id = intId(req.params.id);
    if (!id || typeof req.body.hidden !== 'boolean') return res.status(400).json({ error: 'Send { "hidden": true|false }.' });
    const [result] = await pool.query('UPDATE reports SET is_hidden = ?, hidden_by = ? WHERE id = ?', [
      req.body.hidden ? 1 : 0,
      req.body.hidden ? req.session.user.id : null,
      id,
    ]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Report not found.' });
    res.json({ ok: true, hidden: req.body.hidden });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', requireAdmin, async (req, res, next) => {
  try {
    const id = intId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid report id.' });
    const [result] = await pool.query('DELETE FROM reports WHERE id = ?', [id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Report not found.' });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
