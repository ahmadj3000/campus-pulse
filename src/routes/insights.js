// Dashboard (spec 6), recommendations (spec 9) and shared metadata.
const express = require('express');
const { pool } = require('../db');
const { CATEGORIES, PREFERENCES, BUILDINGS, REPORT_TTL_MINUTES, HALF_LIFE_MINUTES, DUPLICATE_WINDOW_MINUTES } = require('../lib/catalog');
const { resourcesWithEstimates } = require('../lib/data');
const { recommend, validateQuery } = require('../lib/recommend');

const router = express.Router();

router.get('/meta', (req, res) => {
  res.json({
    categories: CATEGORIES,
    preferences: PREFERENCES,
    buildings: BUILDINGS,
    reportTtlMinutes: REPORT_TTL_MINUTES,
    halfLifeMinutes: HALF_LIFE_MINUTES,
    duplicateWindowMinutes: DUPLICATE_WINDOW_MINUTES,
  });
});

router.get('/dashboard', async (req, res, next) => {
  try {
    const items = await resourcesWithEstimates();
    const brief = ({ resource, estimate }) => ({
      id: resource.id,
      name: resource.name,
      building: resource.building,
      category: resource.category,
      status: estimate.label,
      level: estimate.level,
      score: estimate.score,
      activeReports: estimate.activeReports,
      newestAgeMinutes: estimate.newestAgeMinutes,
    });

    const byCategory = {};
    for (const cat of Object.keys(CATEGORIES)) byCategory[cat] = { favorable: 0, mixed: 0, unfavorable: 0, unknown: 0 };
    for (const { resource, estimate } of items) byCategory[resource.category][estimate.level] += 1;

    const observed = items.filter((i) => i.estimate.activeReports > 0);
    const activeReportCount = observed.reduce((n, i) => n + i.estimate.activeReports, 0);

    // Report activity over the last 2 hours in 15-minute buckets (oldest first)
    const [buckets] = await pool.query(
      `SELECT FLOOR(TIMESTAMPDIFF(MINUTE, r.created_at, UTC_TIMESTAMP()) / 15) AS bucket, COUNT(*) AS n
       FROM reports r JOIN resources res ON res.id = r.resource_id AND res.is_active = 1
       WHERE r.is_hidden = 0 AND r.created_at >= UTC_TIMESTAMP() - INTERVAL ? MINUTE
       GROUP BY bucket`,
      [REPORT_TTL_MINUTES]
    );
    const nBuckets = Math.ceil(REPORT_TTL_MINUTES / 15);
    const activity = Array.from({ length: nBuckets }, (_, i) => ({ minutesAgo: (nBuckets - i) * 15, count: 0 }));
    for (const b of buckets) {
      const idx = nBuckets - 1 - Number(b.bucket);
      if (idx >= 0 && idx < nBuckets) activity[idx].count = Number(b.n);
    }

    const [latest] = await pool.query(
      `SELECT r.id, r.condition_code, r.resource_id, res.name AS resource_name, res.category, u.name AS author,
              TIMESTAMPDIFF(MINUTE, r.created_at, UTC_TIMESTAMP()) AS age_minutes
       FROM reports r JOIN resources res ON res.id = r.resource_id AND res.is_active = 1
       JOIN users u ON u.id = r.user_id
       WHERE r.is_hidden = 0 AND r.created_at >= UTC_TIMESTAMP() - INTERVAL ? MINUTE
       ORDER BY r.created_at DESC LIMIT 6`,
      [REPORT_TTL_MINUTES]
    );

    const sortByScore = (dir) => (a, b) => dir * ((a.score ?? 0) - (b.score ?? 0)) || a.name.localeCompare(b.name);

    res.json({
      generatedAt: new Date().toISOString(),
      activeResources: items.length,
      activeReports: activeReportCount,
      observedResources: observed.length,
      recentlyObserved: observed.map(brief).sort((a, b) => a.newestAgeMinutes - b.newestAgeMinutes),
      favorable: items.filter((i) => i.estimate.level === 'favorable').map(brief).sort(sortByScore(-1)),
      unfavorable: items.filter((i) => i.estimate.level === 'unfavorable').map(brief).sort(sortByScore(1)),
      unknownCount: items.filter((i) => i.estimate.level === 'unknown').length,
      byCategory,
      activity,
      latest: latest.map((r) => ({
        id: r.id,
        resourceId: r.resource_id,
        resourceName: r.resource_name,
        condition: (CATEGORIES[r.category].conditions.find((c) => c.code === r.condition_code) || {}).label || r.condition_code,
        author: r.author,
        ageMinutes: Number(r.age_minutes),
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/recommendations', async (req, res, next) => {
  try {
    const query = {
      category: req.query.category,
      building: req.query.building || 'Any',
      preference: req.query.preference || '',
    };
    const error = validateQuery(query);
    if (error) return res.status(400).json({ error });
    if (query.building !== 'Any' && !BUILDINGS.includes(query.building)) {
      return res.status(400).json({ error: 'Unknown building.' });
    }
    const items = await resourcesWithEstimates();
    res.json({ query, results: recommend(query, items) });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
