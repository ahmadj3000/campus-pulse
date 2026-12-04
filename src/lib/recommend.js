// Recommendation engine (spec 9).
// Scores each compatible resource out of 100 and explains every component:
//   Current condition  up to 50  (estimated score x 50; Unknown earns 0)
//   Freshness          up to 15  (newest active report, linear over 120 min)
//   Preference match   up to 25  (desired condition is the current status, or resource has the feature)
//   Location           up to 10  (resource is in the preferred building; skipped for "Any")

const { PREFERENCES, REPORT_TTL_MINUTES, CATEGORIES, parseFeatures } = require('./catalog');

const round1 = (n) => Math.round(n * 10) / 10;

function scoreResource(resource, est, { preference, building }) {
  const explanation = [];
  let total = 0;
  const pref = (PREFERENCES[resource.category] || []).find((p) => p.code === preference) || null;

  // 1) Current condition
  if (est.status === 'unknown') {
    explanation.push('Status Unknown: no valid reports in the last 120 minutes, so it earns 0 condition points.');
  } else {
    const pts = est.score * 50;
    total += pts;
    explanation.push(`Current status "${est.label}" (score ${est.score}) from ${est.activeReports} active report(s): +${round1(pts)}`);
  }

  // 2) Freshness
  if (est.newestAgeMinutes !== null) {
    const pts = 15 * Math.max(0, 1 - est.newestAgeMinutes / REPORT_TTL_MINUTES);
    total += pts;
    explanation.push(`Newest report ${est.newestAgeMinutes} min old: +${round1(pts)} freshness`);
  }

  // 3) Preference
  if (pref) {
    if (pref.type === 'condition') {
      if (est.status === pref.code) {
        total += 25;
        explanation.push(`Matches your preference "${pref.label}": +25`);
      } else if (est.status === 'unknown') {
        explanation.push(`Can't confirm "${pref.label}" without recent reports: +0`);
      } else {
        explanation.push(`Currently "${est.label}", not "${pref.label}": +0`);
      }
    } else {
      const has = parseFeatures(resource.features).includes(pref.code);
      if (has) {
        total += 25;
        explanation.push(`Has ${pref.label.toLowerCase()}: +25`);
      } else {
        explanation.push(`No ${pref.label.toLowerCase()}: +0`);
      }
    }
  }

  // 4) Location
  if (building && building !== 'Any') {
    if (resource.building === building) {
      total += 10;
      explanation.push(`In your preferred building (${building}): +10`);
    } else {
      explanation.push(`In ${resource.building}, not ${building}: +0`);
    }
  }

  return { score: Math.round(total), explanation };
}

/**
 * @param {{category, building, preference}} query
 * @param {Array<{resource, estimate}>} items active resources with their estimates
 */
function recommend(query, items) {
  const { category } = query;
  const results = items
    .filter(({ resource }) => resource.category === category && resource.is_active)
    .map(({ resource, estimate }) => {
      const { score, explanation } = scoreResource(resource, estimate, query);
      return {
        id: resource.id,
        name: resource.name,
        building: resource.building,
        category: resource.category,
        status: estimate.status,
        statusLabel: estimate.label,
        level: estimate.level,
        newestAgeMinutes: estimate.newestAgeMinutes,
        activeReports: estimate.activeReports,
        score,
        explanation,
      };
    });

  // Highest score first. Ties: known status beats Unknown, then alphabetical.
  results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const ak = a.status === 'unknown' ? 1 : 0;
    const bk = b.status === 'unknown' ? 1 : 0;
    if (ak !== bk) return ak - bk;
    return a.name.localeCompare(b.name);
  });

  return results.map((r, i) => ({ rank: i + 1, ...r }));
}

function validateQuery({ category, building, preference }) {
  if (!CATEGORIES[category]) return 'Unknown category';
  if (preference && !(PREFERENCES[category] || []).some((p) => p.code === preference)) {
    return 'Preference is not valid for this category';
  }
  if (building && typeof building !== 'string') return 'Invalid building';
  return null;
}

module.exports = { recommend, scoreResource, validateQuery };
