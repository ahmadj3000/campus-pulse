// Shared queries used by several routes.
const { pool } = require('../db');
const { estimate } = require('./estimate');
const { REPORT_TTL_MINUTES, parseFeatures } = require('./catalog');

// A vote only counts if the voter has NO active report on the same resource.
// Otherwise someone who reported could boost their own view by confirming agreeing
// reports / disputing conflicting ones (one person = several "votes").
const ELIGIBLE_VOTE = `NOT EXISTS (
    SELECT 1 FROM reports rv
    WHERE rv.user_id = v.user_id AND rv.resource_id = r.resource_id AND rv.is_hidden = 0
      AND rv.created_at >= UTC_TIMESTAMP() - INTERVAL ${REPORT_TTL_MINUTES} MINUTE)`;

const REPORT_SELECT = `
  SELECT r.id, r.resource_id, r.user_id, r.condition_code, r.comment, r.created_at,
         r.is_hidden, u.name AS author,
         TIMESTAMPDIFF(SECOND, r.created_at, UTC_TIMESTAMP()) AS age_seconds,
         CAST(COALESCE(SUM(v.vote = 'confirm'), 0) AS UNSIGNED) AS confirms,
         CAST(COALESCE(SUM(v.vote = 'dispute'), 0) AS UNSIGNED) AS disputes
  FROM reports r
  JOIN users u ON u.id = r.user_id
  LEFT JOIN votes v ON v.report_id = r.id AND ${ELIGIBLE_VOTE}`;

function normalizeReport(r) {
  return {
    ...r,
    is_hidden: !!r.is_hidden,
    age_seconds: Number(r.age_seconds),
    confirms: Number(r.confirms),
    disputes: Number(r.disputes),
  };
}

function normalizeResource(r) {
  return { ...r, is_active: !!r.is_active, features: parseFeatures(r.features) };
}

/** Active (non-hidden, non-expired) reports for many resources, grouped by resource id. */
async function activeReportsByResource(resourceIds) {
  const map = new Map(resourceIds.map((id) => [id, []]));
  if (!resourceIds.length) return map;
  const [rows] = await pool.query(
    `${REPORT_SELECT}
     WHERE r.resource_id IN (?) AND r.is_hidden = 0
       AND r.created_at >= UTC_TIMESTAMP() - INTERVAL ? MINUTE
     GROUP BY r.id`,
    [resourceIds, REPORT_TTL_MINUTES]
  );
  for (const row of rows) map.get(row.resource_id).push(normalizeReport(row));
  return map;
}

/** Resources (optionally filtered) each paired with its current estimate. */
async function resourcesWithEstimates({ includeInactive = false } = {}) {
  const [rows] = await pool.query(
    `SELECT * FROM resources ${includeInactive ? '' : 'WHERE is_active = 1'} ORDER BY name`
  );
  const resources = rows.map(normalizeResource);
  const reports = await activeReportsByResource(resources.map((r) => r.id));
  return resources.map((resource) => ({
    resource,
    estimate: estimate(resource.category, reports.get(resource.id)),
  }));
}

/** All reports for one resource (history), with vote totals and the viewer's own vote. */
/** Does this user have an active (non-hidden, <=120 min) report on this resource? */
async function hasActiveReport(userId, resourceId) {
  const [rows] = await pool.query(
    `SELECT 1 FROM reports WHERE user_id = ? AND resource_id = ? AND is_hidden = 0
       AND created_at >= UTC_TIMESTAMP() - INTERVAL ? MINUTE LIMIT 1`,
    [userId, resourceId, REPORT_TTL_MINUTES]
  );
  return rows.length > 0;
}

async function reportsForResource(resourceId, viewerId, { includeHidden = false, limit = 50 } = {}) {
  const [rows] = await pool.query(
    `${REPORT_SELECT}
     WHERE r.resource_id = ? ${includeHidden ? '' : 'AND r.is_hidden = 0'}
     GROUP BY r.id
     ORDER BY r.created_at DESC
     LIMIT ?`,
    [resourceId, limit]
  );
  const reports = rows.map(normalizeReport);
  if (viewerId && reports.length) {
    const [mine] = await pool.query(
      'SELECT report_id, vote FROM votes WHERE user_id = ? AND report_id IN (?)',
      [viewerId, reports.map((r) => r.id)]
    );
    const byId = new Map(mine.map((m) => [m.report_id, m.vote]));
    for (const r of reports) r.my_vote = byId.get(r.id) || null;
  }
  return reports;
}

module.exports = {
  ELIGIBLE_VOTE,
  REPORT_SELECT,
  normalizeReport,
  normalizeResource,
  activeReportsByResource,
  resourcesWithEstimates,
  reportsForResource,
  hasActiveReport,
};
