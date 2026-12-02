// Single source of truth for categories, valid report conditions,
// feature tags and recommendation preferences. Served to the browser via /api/meta.

// Conditions are ordered from most favorable to least favorable.
// `score` is used by the estimation logic: 1 = favorable, 0 = unfavorable.
const CATEGORIES = {
  study_area: {
    label: 'Study Area',
    conditions: [
      { code: 'quiet', label: 'Quiet', score: 1 },
      { code: 'moderate', label: 'Moderate noise', score: 0.5 },
      { code: 'crowded', label: 'Crowded', score: 0 },
    ],
    features: { outlets: 'Power outlets', group_rooms: 'Group rooms', silent_zone: 'Silent zone', natural_light: 'Natural light' },
  },
  computer_lab: {
    label: 'Computer Lab',
    conditions: [
      { code: 'many_free', label: 'Many free seats', score: 1 },
      { code: 'few_free', label: 'Few free seats', score: 0.5 },
      { code: 'full', label: 'Full', score: 0 },
    ],
    features: { windows: 'Windows PCs', mac: 'Macs', gpu: 'GPU workstations', scanner: 'Scanner' },
  },
  printer: {
    label: 'Printer',
    conditions: [
      { code: 'working', label: 'Working', score: 1 },
      { code: 'low_supplies', label: 'Low paper/toner', score: 0.5 },
      { code: 'out_of_order', label: 'Out of order', score: 0 },
    ],
    features: { color: 'Color printing', duplex: 'Double-sided', scan: 'Scan to email' },
  },
  cafeteria: {
    label: 'Cafeteria',
    conditions: [
      { code: 'short_wait', label: 'Short wait', score: 1 },
      { code: 'moderate_wait', label: 'Moderate wait', score: 0.5 },
      { code: 'long_wait', label: 'Long wait', score: 0 },
    ],
    features: { coffee: 'Coffee bar', vegetarian: 'Vegetarian options', outdoor_seating: 'Outdoor seating' },
  },
};

// Category-relevant preferences for the recommendation engine.
// type 'condition' = the user wants the most favorable current condition.
// type 'feature'   = the user wants resources with that feature tag.
const PREFERENCES = {
  study_area: [
    { code: 'quiet', label: 'Quiet right now', type: 'condition' },
    { code: 'outlets', label: 'Power outlets', type: 'feature' },
    { code: 'group_rooms', label: 'Group rooms', type: 'feature' },
    { code: 'silent_zone', label: 'Silent zone', type: 'feature' },
  ],
  computer_lab: [
    { code: 'many_free', label: 'Free seats right now', type: 'condition' },
    { code: 'mac', label: 'Macs', type: 'feature' },
    { code: 'gpu', label: 'GPU workstations', type: 'feature' },
  ],
  printer: [
    { code: 'working', label: 'Working right now', type: 'condition' },
    { code: 'color', label: 'Color printing', type: 'feature' },
    { code: 'duplex', label: 'Double-sided', type: 'feature' },
  ],
  cafeteria: [
    { code: 'short_wait', label: 'Short wait right now', type: 'condition' },
    { code: 'coffee', label: 'Coffee bar', type: 'feature' },
    { code: 'vegetarian', label: 'Vegetarian options', type: 'feature' },
  ],
};

const BUILDINGS = ['Jafet Library', 'Nicely Hall', 'Bechtel', 'West Hall', 'OSB', 'Hostler Center'];

// Tunable constants for the freshness model
const REPORT_TTL_MINUTES = 120;     // reports older than this are excluded from current status
const HALF_LIFE_MINUTES = 30;       // a report's weight halves every 30 minutes
const DUPLICATE_WINDOW_MINUTES = 10;

function isValidCategory(c) {
  return Object.prototype.hasOwnProperty.call(CATEGORIES, c);
}

function getCondition(category, code) {
  if (!isValidCategory(category)) return null;
  return CATEGORIES[category].conditions.find((c) => c.code === code) || null;
}

function parseFeatures(str) {
  return String(str || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

module.exports = {
  CATEGORIES,
  PREFERENCES,
  BUILDINGS,
  REPORT_TTL_MINUTES,
  HALF_LIFE_MINUTES,
  DUPLICATE_WINDOW_MINUTES,
  isValidCategory,
  getCondition,
  parseFeatures,
};
