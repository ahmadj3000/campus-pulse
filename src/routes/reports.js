// Community validation (spec 8) and report moderation (spec 10).
const express = require('express');
const { pool } = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { intId } = require('../lib/validate');
const { REPORT_TTL_MINUTES, CATEGORIES } = require('../lib/catalog');
const { estimate } = require('../lib/estimate');
const { activeReportsByResource, REPORT_SELECT, ELIGIBLE_VOTE, normalizeReport, hasActiveReport } = require('../lib/data');

const router = express.Router();

async function loadReport(id) {
  const [rows] = await pool.query(
    `SELECT r.*, res.category, TIMESTAMPDIFF(SECOND, r.created_at, UTC_TIMESTAMP()) AS age_seconds
     FROM reports r JOIN resources res ON res.id = r.resource_id WHERE r.id = ?`,
    [id]
  );
  return rows[0] || null;
}

async function voteSummary(reportId, userId, resourceId, category) {
  const [[counts]] = await pool.query(
    `SELECT CAST(COALESCE(SUM(vote='confirm'),0) AS UNSIGNED) AS confirms,
            CAST(COALESCE(SUM(vote='dispute'),0) AS UNSIGNED) AS disputes
     FROM votes v JOIN reports r ON r.id = v.report_id
     WHERE v.report_id = ? AND ${ELIGIBLE_VOTE}`,
    [reportId]
  );
  const [mineRows] = await pool.query('SELECT vote FROM votes WHERE report_id = ? AND user_id = ?', [reportId, userId]);
  const mine = mineRows[0];
  const active = await activeReportsByResource([resourceId]);
  return {
    reportId,
    confirms: Number(counts.confirms),
    disputes: Number(counts.disputes),
    myVote: mine ? mine.vote : null,
    estimate: estimate(category, active.get(resourceId)),
  };
}

// Cast or change a vote: PUT /api/reports/:id/vote { vote: 'confirm' | 'dispute' }
router.put('/:id/vote', requireAuth, async (req, res, next) => {
  try {
    const id = intId(req.params.id);
    const vote = req.body.vote;
    if (!id) return res.status(400).json({ error: 'Invalid report id.' });
    if (vote !== 'confirm' && vote !== 'dispute') return res.status(400).json({ error: 'Vote must be "confirm" or "dispute".' });

    const report = await loadReport(id);
    if (!report || report.is_hidden) return res.status(404).json({ error: 'Report not found.' });
    const user = req.session.user;
    if (report.user_id === user.id) return res.status(403).json({ error: "You can't vote on your own report." });
    if (Number(report.age_seconds) / 60 > REPORT_TTL_MINUTES) {
      return res.status(400).json({ error: 'This report has expired and can no longer be voted on.' });
    }
    if (await hasActiveReport(user.id, report.resource_id)) {
      return res.status(403).json({
        error: `You reported on this resource in the last ${REPORT_TTL_MINUTES} minutes, so you can't vote on its reports.`,
      });
    }

    // The UNIQUE(user_id, report_id) constraint guarantees a single vote; changing it updates the row.
    await pool.query(
      `INSERT INTO votes (report_id, user_id, vote) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE vote = VALUES(vote)`,
      [id, user.id, vote]
    );
    res.json(await voteSummary(id, user.id, report.resource_id, report.category));
  } catch (err) {
    next(err);
  }
});

// Withdraw a vote
router.delete('/:id/vote', requireAuth, async (req, res, next) => {
  try {
    const id = intId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid report id.' });
    const report = await loadReport(id);
    if (!report) return res.status(404).json({ error: 'Report not found.' });
    await pool.query('DELETE FROM votes WHERE report_id = ? AND user_id = ?', [id, req.session.user.id]);
    res.json(await voteSummary(id, req.session.user.id, report.resource_id, report.category));
  } catch (err) {
    next(err);
  }
});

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
