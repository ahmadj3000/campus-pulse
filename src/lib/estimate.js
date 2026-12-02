// Freshness-weighted status estimation (spec 7) with community votes (spec 8).
//
// For every non-hidden report younger than REPORT_TTL_MINUTES:
//   recency weight = 0.5 ^ (age / HALF_LIFE)            -> newer reports count more
//   vote factor    = (1 + confirms) / (1 + disputes)    -> confirms boost, disputes reduce
//   weight         = recency * vote factor
// The estimated status is the condition with the largest total weight.
// The estimated score is the weighted average of condition scores (0..1).
// If there is no active report, status is "Unknown" (never favorable).

const { CATEGORIES, REPORT_TTL_MINUTES, HALF_LIFE_MINUTES } = require('./catalog');

function recencyWeight(ageMinutes) {
  return Math.pow(0.5, ageMinutes / HALF_LIFE_MINUTES);
}

function voteFactor(confirms, disputes) {
  return (1 + (confirms || 0)) / (1 + (disputes || 0));
}

function isActive(report) {
  return !report.is_hidden && report.age_seconds / 60 <= REPORT_TTL_MINUTES;
}

function levelFromScore(score) {
  if (score === null) return 'unknown';
  if (score >= 0.67) return 'favorable';
  if (score <= 0.33) return 'unfavorable';
  return 'mixed';
}

/**
 * @param {string} category resource category
 * @param {Array<{condition_code, age_seconds, confirms, disputes, is_hidden}>} reports
 */
function estimate(category, reports) {
  const conditions = CATEGORIES[category] ? CATEGORIES[category].conditions : [];
  const active = (reports || []).filter(isActive);

  const totals = {};
  let totalWeight = 0;
  let weightedScore = 0;
  let newestAge = null;

  for (const r of active) {
    const cond = conditions.find((c) => c.code === r.condition_code);
    if (!cond) continue;
    const ageMin = r.age_seconds / 60;
    const w = recencyWeight(ageMin) * voteFactor(Number(r.confirms), Number(r.disputes));
    totals[cond.code] = (totals[cond.code] || 0) + w;
    totalWeight += w;
    weightedScore += w * cond.score;
    if (newestAge === null || ageMin < newestAge) newestAge = ageMin;
  }

  if (totalWeight <= 0) {
    return {
      status: 'unknown',
      label: 'Unknown',
      score: null,
      level: 'unknown',
      confidence: 0,
      activeReports: active.length,
      newestAgeMinutes: null,
      breakdown: [],
    };
  }

  let best = null;
  for (const c of conditions) {
    if (totals[c.code] && (!best || totals[c.code] > totals[best.code])) best = c;
  }
  const score = weightedScore / totalWeight;

  return {
    status: best.code,
    label: best.label,
    score: Math.round(score * 100) / 100,
    level: levelFromScore(score),
    confidence: Math.round((totals[best.code] / totalWeight) * 100) / 100,
    activeReports: active.length,
    newestAgeMinutes: Math.round(newestAge),
    breakdown: conditions
      .filter((c) => totals[c.code])
      .map((c) => ({ code: c.code, label: c.label, share: Math.round((totals[c.code] / totalWeight) * 100) / 100 })),
  };
}

module.exports = { estimate, recencyWeight, voteFactor, isActive, levelFromScore };
