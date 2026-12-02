// Shared metadata for the front end. Dashboard (spec 6) and recommendations (spec 9) go here too.
const express = require('express');
const { CATEGORIES, PREFERENCES, BUILDINGS, REPORT_TTL_MINUTES, HALF_LIFE_MINUTES, DUPLICATE_WINDOW_MINUTES } = require('../lib/catalog');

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

// TODO (Mohammad): GET /dashboard        aggregate stats + chart data      (spec 6)
// TODO (Mohammad): GET /recommendations  ranked + explained results       (spec 9)
// Contracts in docs/TASKS.md. Use resourcesWithEstimates() from lib/data.js.

module.exports = router;
