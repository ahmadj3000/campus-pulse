// Unit tests for the estimation algorithm and validation helpers. Run: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const { estimate, recencyWeight } = require('../src/lib/estimate');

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
