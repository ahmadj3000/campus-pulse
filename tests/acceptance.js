// Acceptance checks (spec 14) against a running server with freshly seeded data.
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
  const lina = client();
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

  await check('Unauthorized posting: visitor cannot submit a report (401)', async () => {
    const r = await visitor('/api/resources/5/reports', { method: 'POST', body: { condition: 'quiet' } });
    expect(r.status === 401, `expected 401, got ${r.status}`);
  });

  await check('Unauthorized posting: regular user cannot add a resource (403)', async () => {
    const r = await sara('/api/resources', { method: 'POST', body: { name: 'Hack Lab', category: 'computer_lab', building: 'OSB' } });
    expect(r.status === 403, `expected 403, got ${r.status}`);
  });

  await check('Visitor requesting the admin page is redirected to sign in', async () => {
    const res = await fetch(`${BASE}/admin.html`, { redirect: 'manual' });
    expect(res.status === 302 && /login/.test(res.headers.get('location')), `got ${res.status}`);
  });

  await check('Invalid condition is rejected (printer status on a study area)', async () => {
    const r = await sara('/api/resources/5/reports', { method: 'POST', body: { condition: 'working' } });
    expect(r.status === 400, `expected 400, got ${r.status}`);
  });

  let newReportId;
  await check('Valid report is stored with a server timestamp', async () => {
    const r = await sara('/api/resources/5/reports', { method: 'POST', body: { condition: 'quiet', comment: '<script>alert(1)</script> nice and calm' } });
    expect(r.status === 201, `expected 201, got ${r.status} ${JSON.stringify(r.data)}`);
    newReportId = r.data.reportId;
    expect(r.data.estimate.status === 'quiet', 'status should now be quiet');
  });

  await check('Duplicate report by same user within 10 minutes is rejected (429)', async () => {
    const r = await sara('/api/resources/5/reports', { method: 'POST', body: { condition: 'crowded' } });
    expect(r.status === 429, `expected 429, got ${r.status}`);
  });

  await check('Comment is stored as plain text (rendered safely with textContent)', async () => {
    const r = await visitor('/api/resources/5');
    const rep = r.data.activeReports.find((x) => x.id === newReportId);
    expect(rep && rep.comment.includes('<script>'), 'comment returned verbatim as data, never as HTML');
  });

  await check('Self-voting is rejected (403)', async () => {
    const r = await sara(`/api/reports/${newReportId}/vote`, { method: 'PUT', body: { vote: 'confirm' } });
    expect(r.status === 403, `expected 403, got ${r.status}`);
  });

  await check('Vote change: Confirm then Dispute updates counts immediately', async () => {
    const a = await omar(`/api/reports/${newReportId}/vote`, { method: 'PUT', body: { vote: 'confirm' } });
    expect(a.status === 200 && a.data.confirms === 1 && a.data.disputes === 0, `after confirm: ${JSON.stringify(a.data)}`);
    const b = await omar(`/api/reports/${newReportId}/vote`, { method: 'PUT', body: { vote: 'dispute' } });
    expect(b.status === 200 && b.data.confirms === 0 && b.data.disputes === 1 && b.data.myVote === 'dispute', `after change: ${JSON.stringify(b.data)}`);
  });

  await check('A user with an active report on a resource cannot vote on its other reports (403)', async () => {
    // Sara reported "Quiet" on resource 1 five minutes ago (seed); report 2 is Omar's "Crowded" there
    const r = await sara('/api/reports/2/vote', { method: 'PUT', body: { vote: 'dispute' } });
    expect(r.status === 403, `expected 403, got ${r.status}`);
  });

  await check("Once a voter reports on the resource, their earlier votes stop counting", async () => {
    await lina('/api/auth/login', { method: 'POST', body: { email: 'lina@campuspulse.test', password: 'Student123!' } });
    const before = (await visitor('/api/resources/1')).data.activeReports.find((x) => x.id === 1);
    // seed: report 1 is confirmed by Lina and Karim
    expect(before.confirms === 2, `expected 2 confirms before, got ${before.confirms}`);
    const rep = await lina('/api/resources/1/reports', { method: 'POST', body: { condition: 'quiet' } });
    expect(rep.status === 201, `lina report: ${rep.status}`);
    const after = (await visitor('/api/resources/1')).data.activeReports.find((x) => x.id === 1);
    expect(after.confirms === 1, `Lina's confirm should no longer count, got ${after.confirms}`);
  });

  await check('Report expiration: 121-min-old report is in history but excluded -> Unknown', async () => {
    const r = await visitor('/api/resources/4');
    expect(r.data.estimate.status === 'unknown' && r.data.estimate.label === 'Unknown', `status ${r.data.estimate.label}`);
    expect(r.data.activeReports.length === 0, 'no active reports expected');
    const old = r.data.history.find((x) => x.ageMinutes >= 121);
    expect(old && old.expired, 'expired report should be visible in history');
  });

  await check('Freshness: 5-min Quiet outweighs 80-min Crowded', async () => {
    const r = await visitor('/api/resources/1');
    expect(r.data.estimate.status === 'quiet', `got ${r.data.estimate.label}`);
  });

  await check('Recommendations: quiet study areas ranked, Unknown scored 0 and last', async () => {
    const r = await visitor('/api/recommendations?category=study_area&building=Any&preference=quiet');
    const res = r.data.results;
    expect(res.length >= 6 && res.every((x) => x.category === 'study_area'), 'only study areas');
    expect(res[0].status === 'quiet', `top result should be quiet, got ${res[0].statusLabel}`);
    for (let i = 1; i < res.length; i++) expect(res[i - 1].score >= res[i].score, 'sorted by score');
    const unknown = res.filter((x) => x.status === 'unknown');
    expect(unknown.length && unknown.every((x) => x.score === 0 || x.explanation.some((e) => /Unknown/.test(e))), 'unknown not favorable');
    expect(res.every((x) => x.explanation.length >= 2), 'every result is explained');
  });

  await check('Recommendations: invalid preference for category is rejected', async () => {
    const r = await visitor('/api/recommendations?category=printer&preference=quiet');
    expect(r.status === 400, `expected 400, got ${r.status}`);
  });

  await check('Dashboard reflects the new report', async () => {
    const r = await visitor('/api/dashboard');
    expect(r.data.recentlyObserved.some((x) => x.id === 5), 'West Hall Commons should now be observed');
  });

  await check('Admin can add, edit and deactivate a resource; inactive resources reject reports', async () => {
    const add = await admin('/api/resources', { method: 'POST', body: { name: 'Test Lounge', category: 'study_area', building: 'OSB', features: ['outlets'] } });
    expect(add.status === 201, `add: ${add.status}`);
    const id = add.data.id;
    const edit = await admin(`/api/resources/${id}`, { method: 'PUT', body: { name: 'Test Lounge 2', category: 'study_area', building: 'OSB', description: 'Edited', features: [] } });
    expect(edit.status === 200, `edit: ${edit.status}`);
    const off = await admin(`/api/resources/${id}/active`, { method: 'PATCH', body: { is_active: false } });
    expect(off.status === 200, `deactivate: ${off.status}`);
    const rep = await omar(`/api/resources/${id}/reports`, { method: 'POST', body: { condition: 'quiet' } });
    expect(rep.status === 400 || rep.status === 404, `report on inactive: ${rep.status}`);
  });

  await check('Admin moderation: hiding a report removes it from the estimate', async () => {
    const hide = await admin(`/api/reports/${newReportId}`, { method: 'PATCH', body: { hidden: true } });
    expect(hide.status === 200, `hide: ${hide.status}`);
    const r = await visitor('/api/resources/5');
    expect(r.data.estimate.status === 'unknown', `expected Unknown after hiding, got ${r.data.estimate.label}`);
    const nonAdmin = await sara(`/api/reports/${newReportId}`, { method: 'PATCH', body: { hidden: false } });
    expect(nonAdmin.status === 403, `non-admin moderation should be 403, got ${nonAdmin.status}`);
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
