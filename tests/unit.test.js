// Unit tests for the estimation and recommendation algorithms and validation helpers. Run: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const { estimate, recencyWeight } = require('../src/lib/estimate');
const { recommend } = require('../src/lib/recommend');

const rep = (condition_code, ageMin, extra = {}) => ({
  condition_code, age_seconds: ageMin * 60, confirms: 0, disputes: 0, is_hidden: false, ...extra,
});

test('no reports -> Unknown', () => {
  const e = estimate('study_area', []);
  assert.equal(e.status, 'unknown');
  assert.equal(e.label, 'Unknown');
  assert.equal(e.score, null);
});

test('5-min-old Quiet outweighs 80-min-old Crowded (spec 7 example)', () => {
  const e = estimate('study_area', [rep('quiet', 5), rep('crowded', 80)]);
  assert.equal(e.status, 'quiet');
  assert.equal(e.level, 'favorable');
});

test('reports older than 120 minutes are excluded -> Unknown', () => {
  const e = estimate('study_area', [rep('crowded', 121)]);
  assert.equal(e.status, 'unknown');
  assert.equal(e.activeReports, 0);
});

test('a report at exactly 120 minutes still counts', () => {
  assert.equal(estimate('printer', [rep('working', 120)]).status, 'working');
});

test('hidden (moderated) reports are ignored', () => {
  assert.equal(estimate('printer', [rep('working', 5, { is_hidden: true })]).status, 'unknown');
});

test('newer reports weigh more', () => {
  assert.ok(recencyWeight(5) > recencyWeight(80));
  assert.equal(recencyWeight(30).toFixed(2), '0.50');
});

test('disputes reduce influence, confirms increase it', () => {
  // equal age, opposite conditions: the confirmed one wins
  const a = estimate('cafeteria', [rep('short_wait', 10, { confirms: 2 }), rep('long_wait', 10)]);
  assert.equal(a.status, 'short_wait');
  const b = estimate('cafeteria', [rep('short_wait', 10, { disputes: 3 }), rep('long_wait', 10)]);
  assert.equal(b.status, 'long_wait');
});

test('invalid condition codes are ignored', () => {
  assert.equal(estimate('cafeteria', [rep('working', 1)]).status, 'unknown');
});

test('AUB student email format', () => {
  const { isAubStudentEmail } = require('../src/lib/validate');
  for (const ok of ['abc12@mail.aub.edu', 'XYZ99@mail.aub.edu', ' aaj31@mail.aub.edu ']) assert.ok(isAubStudentEmail(ok), ok);
  for (const bad of ['ab12@mail.aub.edu', 'abcd12@mail.aub.edu', 'abc1@mail.aub.edu', 'abc123@mail.aub.edu', '12abc@mail.aub.edu',
    'abc12@aub.edu.lb', 'abc12@mail.aub.edu.evil.com', 'abc12@gmail.com']) assert.ok(!isAubStudentEmail(bad), bad);
});

test('recommendations: Unknown is never treated as favorable', () => {
  const items = [
    { resource: { id: 1, name: 'A', category: 'study_area', building: 'X', features: 'outlets', is_active: true }, estimate: estimate('study_area', []) },
    { resource: { id: 2, name: 'B', category: 'study_area', building: 'Y', features: '', is_active: true }, estimate: estimate('study_area', [rep('quiet', 5)]) },
  ];
  const r = recommend({ category: 'study_area', building: 'Any', preference: 'quiet' }, items);
  assert.equal(r[0].id, 2);
  assert.equal(r[1].status, 'unknown');
  assert.equal(r[1].score, 0);
  assert.ok(r[1].explanation.some((x) => /Unknown/.test(x)));
});

test('recommendations: preferred building and features add points, results only include category', () => {
  const items = [
    { resource: { id: 1, name: 'Lab A', category: 'computer_lab', building: 'Bechtel', features: 'gpu', is_active: true }, estimate: estimate('computer_lab', [rep('many_free', 10)]) },
    { resource: { id: 2, name: 'Lab B', category: 'computer_lab', building: 'OSB', features: '', is_active: true }, estimate: estimate('computer_lab', [rep('many_free', 10)]) },
    { resource: { id: 3, name: 'Printer', category: 'printer', building: 'Bechtel', features: '', is_active: true }, estimate: estimate('printer', []) },
  ];
  const r = recommend({ category: 'computer_lab', building: 'Bechtel', preference: 'gpu' }, items);
  assert.equal(r.length, 2);
  assert.equal(r[0].id, 1);
  assert.equal(r[0].score - r[1].score, 35); // +25 feature, +10 location
});
