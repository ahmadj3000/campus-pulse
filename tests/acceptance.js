// Acceptance checks for the foundation (auth, roles, estimation, admin) against a running,
// freshly seeded server. Teammates: add checks for your specs here (see docs/TASKS.md).
//   npm run db:setup && npm start      (in one terminal)
//   npm run test:acceptance            (in another)
// BASE_URL can point at the deployed site too.

const BASE = process.env.BASE_URL || 'http://localhost:3000';

function client() {
  let cookie = '';
  return async (path, { method = 'GET', body } = {}) => {
    const headers = { Accept: 'application/json' };
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(BASE + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, redirect: 'manual' });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  };
}

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✔ ${name}`);
  } catch (err) {
    failed++;
    console.log(`  ✘ ${name}\n      ${err.message}`);
  }
}
function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}

(async () => {
  console.log(`Acceptance cases against ${BASE}\n`);
  const visitor = client();
  const sara = client();
  const omar = client();
  const admin = client();
  const fresh = client();

  await check('Invalid login is rejected with 401', async () => {
    const r = await visitor('/api/auth/login', { method: 'POST', body: { email: 'sara@campuspulse.test', password: 'wrong-password' } });
    expect(r.status === 401, `expected 401, got ${r.status}`);
    expect(/invalid/i.test(r.data.error), 'expected an "invalid" message');
  });

  await check('Valid logins succeed (user + admin)', async () => {
    expect((await sara('/api/auth/login', { method: 'POST', body: { email: 'sara@campuspulse.test', password: 'Student123!' } })).status === 200, 'sara');
    expect((await omar('/api/auth/login', { method: 'POST', body: { email: 'omar@campuspulse.test', password: 'Student123!' } })).status === 200, 'omar');
    const a = await admin('/api/auth/login', { method: 'POST', body: { email: 'admin@campuspulse.test', password: 'Admin123!' } });
    expect(a.status === 200 && a.data.user.role === 'admin', 'admin');
  });

  await check('Registration rejects non-AUB emails', async () => {
    for (const email of ['someone@gmail.com', 'ab12@mail.aub.edu', 'abcd12@mail.aub.edu', 'abc123@mail.aub.edu', 'abc12@aub.edu.lb']) {
      const r = await fresh('/api/auth/register', { method: 'POST', body: { name: 'Test', email, password: 'Password123' } });
      expect(r.status === 400, `${email} should be rejected, got ${r.status}`);
    }
  });

  const letters = Array.from({ length: 3 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('');
  const newEmail = `${letters}${String(Math.floor(Math.random() * 90) + 10)}@mail.aub.edu`;
  let devCode;
  await check('Sign-up with an AUB email sends a code and does not sign in yet (202)', async () => {
    const r = await fresh('/api/auth/register', { method: 'POST', body: { name: 'New Student', email: newEmail, password: 'Password123' } });
    expect(r.status === 202 && r.data.needsVerification, `expected 202, got ${r.status} ${JSON.stringify(r.data)}`);
    devCode = r.data.devCode;
    const me = await fresh('/api/auth/me');
    expect(me.data.user === null, 'should not be signed in before verifying');
  });

  await check('Unverified account cannot sign in (403 needsVerification)', async () => {
    const r = await fresh('/api/auth/login', { method: 'POST', body: { email: newEmail, password: 'Password123' } });
    expect(r.status === 403 && r.data.needsVerification, `expected 403, got ${r.status}`);
  });

  await check('Wrong verification code is rejected; resend is rate-limited', async () => {
    const wrong = devCode === '000000' ? '111111' : '000000';
    const r = await fresh('/api/auth/verify', { method: 'POST', body: { email: newEmail, code: wrong } });
    expect(r.status === 400 && /attempt/.test(r.data.error), `expected 400, got ${r.status} ${r.data.error}`);
    const again = await fresh('/api/auth/resend', { method: 'POST', body: { email: newEmail } });
    expect(again.status === 429, `resend within 60s should be 429, got ${again.status}`);
  });

  if (devCode) {
    await check('Correct code verifies the email and signs the user in', async () => {
      const r = await fresh('/api/auth/verify', { method: 'POST', body: { email: newEmail, code: devCode } });
      expect(r.status === 200 && r.data.user.email === newEmail, `expected 200, got ${r.status} ${JSON.stringify(r.data)}`);
      const me = await fresh('/api/auth/me');
      expect(me.data.user && me.data.user.email === newEmail, 'should be signed in');
      const dup = await visitor('/api/auth/register', { method: 'POST', body: { name: 'Someone Else', email: newEmail, password: 'Password123' } });
      expect(dup.status === 409, `verified email can't be re-registered, got ${dup.status}`);
    });
  } else {
    console.log('  – skipped code-verification check (real email transport configured; code is in the inbox)');
  }

  await check('Unauthorized: regular user cannot add a resource (403)', async () => {
    const r = await sara('/api/resources', { method: 'POST', body: { name: 'Hack Lab', category: 'computer_lab', building: 'OSB' } });
    expect(r.status === 403, `expected 403, got ${r.status}`);
  });

  await check('Unauthorized: visitor cannot add a resource (401)', async () => {
    const r = await visitor('/api/resources', { method: 'POST', body: { name: 'Hack Lab', category: 'computer_lab', building: 'OSB' } });
    expect(r.status === 401, `expected 401, got ${r.status}`);
  });

  await check('Visitor requesting the admin page is redirected to sign in', async () => {
    const res = await fetch(`${BASE}/admin.html`, { redirect: 'manual' });
    expect(res.status === 302 && /login/.test(res.headers.get('location')), `got ${res.status}`);
  });

  const statusOf = async (id) => {
    const r = await admin('/api/resources?all=1');
    return r.data.resources.find((x) => x.id === id).estimate;
  };

  await check('Freshness: 5-min Quiet outweighs 80-min Crowded (resource 1)', async () => {
    const e = await statusOf(1);
    expect(e.status === 'quiet', `got ${e.label}`);
  });

  await check('Expiration: resource with only a 121-min-old report is Unknown', async () => {
    const e = await statusOf(4);
    expect(e.status === 'unknown' && e.label === 'Unknown' && e.activeReports === 0, `got ${e.label}`);
  });

  await check('Inactive resources are hidden from the public list', async () => {
    const r = await visitor('/api/resources');
    expect(!r.data.resources.some((x) => x.id === 18), 'resource 18 (inactive) should be hidden');
    const a = await admin('/api/resources?all=1');
    expect(a.data.resources.some((x) => x.id === 18), 'admin should see inactive resources');
  });

  await check('Admin can add, edit and deactivate a resource; bad input is rejected', async () => {
    const bad = await admin('/api/resources', { method: 'POST', body: { name: 'X', category: 'spaceship', building: '' } });
    expect(bad.status === 400 && bad.data.fields && bad.data.fields.category, `validation: ${bad.status}`);
    const add = await admin('/api/resources', { method: 'POST', body: { name: 'Test Lounge', category: 'study_area', building: 'OSB', features: ['outlets'] } });
    expect(add.status === 201, `add: ${add.status}`);
    const id = add.data.id;
    const edit = await admin(`/api/resources/${id}`, { method: 'PUT', body: { name: 'Test Lounge 2', category: 'study_area', building: 'OSB', description: 'Edited', features: [] } });
    expect(edit.status === 200, `edit: ${edit.status}`);
    const off = await admin(`/api/resources/${id}/active`, { method: 'PATCH', body: { is_active: false } });
    expect(off.status === 200, `deactivate: ${off.status}`);
  });

  await check('Admin moderation: hiding a report removes it from the estimate', async () => {
    // seed: resource 1 = Sara "Quiet" 5 min ago (report 1) vs Omar "Crowded" 80 min ago (report 2)
    const nonAdmin = await sara('/api/reports/1', { method: 'PATCH', body: { hidden: true } });
    expect(nonAdmin.status === 403, `non-admin moderation should be 403, got ${nonAdmin.status}`);
    const hide = await admin('/api/reports/1', { method: 'PATCH', body: { hidden: true } });
    expect(hide.status === 200, `hide: ${hide.status}`);
    const e = await statusOf(1);
    expect(e.status === 'crowded', `after hiding the Quiet report, status should be Crowded, got ${e.label}`);
    await admin('/api/reports/1', { method: 'PATCH', body: { hidden: false } });
  });

  await check('Recommendations: quiet study areas ranked, Unknown scored 0, every score explained', async () => {
    const r = await visitor('/api/recommendations?category=study_area&building=Any&preference=quiet');
    const res = r.data.results;
    expect(res.length >= 6 && res.every((x) => x.category === 'study_area'), 'only study areas');
    expect(res[0].status === 'quiet', `top result should be quiet, got ${res[0].statusLabel}`);
    for (let i = 1; i < res.length; i++) expect(res[i - 1].score >= res[i].score, 'sorted by score');
    const unknown = res.filter((x) => x.status === 'unknown');
    expect(unknown.length && unknown.every((x) => x.score === 0), 'Unknown must not earn condition points');
    expect(res.every((x) => x.explanation.length >= 2), 'every result is explained');
  });

  await check('Recommendations: preferred building adds points', async () => {
    const r = await visitor('/api/recommendations?category=printer&building=Bechtel&preference=duplex');
    const bechtel = r.data.results.find((x) => x.building === 'Bechtel');
    expect(bechtel && bechtel.explanation.some((e) => /preferred building/.test(e)), 'building bonus explained');
  });

  await check('Recommendations: invalid input is rejected (400)', async () => {
    expect((await visitor('/api/recommendations?category=printer&preference=quiet')).status === 400, 'bad preference');
    expect((await visitor('/api/recommendations?category=spaceship')).status === 400, 'bad category');
    expect((await visitor('/api/recommendations?category=printer&building=Mars')).status === 400, 'bad building');
  });

  await check('Dashboard: counts, favorable/unfavorable lists, chart data', async () => {
    const r = await visitor('/api/dashboard');
    const d = r.data;
    expect(r.status === 200 && d.activeResources === 17, `activeResources ${d.activeResources}`);
    expect(d.activeReports > 0 && d.observedResources > 0, 'active report counts');
    expect(d.favorable.every((x) => x.level === 'favorable') && d.unfavorable.every((x) => x.level === 'unfavorable'), 'lists by level');
    const cats = Object.keys(d.byCategory);
    expect(cats.length === 4 && Array.isArray(d.activity) && d.activity.length === 8, 'chart data present');
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
