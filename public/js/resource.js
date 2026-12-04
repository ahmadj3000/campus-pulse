// Resource details (spec 4), reporting (spec 5), freshness display (spec 7), voting (spec 8)
import {
  api, el, $, initNav, getMe, getMeta, statusBadge, timeAgo, showError, toast, goToLogin,
  categoryLabel, conditionLabel, featureLabel, CATEGORY_ICON, LEVEL_LABEL,
} from './common.js';

const id = Number(new URLSearchParams(location.search).get('id'));
const root = $('#resource-root');
const state = { data: null, user: null, meta: null, tab: 'active' };
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('campus-pulse') : null;
const notify = () => channel && channel.postMessage({ type: 'changed', resourceId: id });
const LEVEL_COLOR = { favorable: 'var(--fav)', mixed: 'var(--mix)', unfavorable: 'var(--unf)', unknown: 'var(--unk)' };

function conditionLevel(category, code) {
  const c = state.meta.categories[category].conditions.find((x) => x.code === code);
  if (!c) return 'unknown';
  return c.score >= 0.67 ? 'favorable' : c.score <= 0.33 ? 'unfavorable' : 'mixed';
}

// ---------- Status ----------
function statusSection() {
  const { resource, estimate: est } = state.data;
  const ttl = state.meta.reportTtlMinutes;
  const bar = el('div', { class: 'share-bar', role: 'img', 'aria-label': est.breakdown.map((b) => `${b.label} ${Math.round(b.share * 100)}%`).join(', ') || 'No active reports' },
    est.breakdown.map((b) => el('span', { style: `width:${b.share * 100}%;background:${LEVEL_COLOR[conditionLevel(resource.category, b.code)]}`, title: `${b.label}: ${Math.round(b.share * 100)}%` })));

  return el('section', { class: 'card section', id: 'status', 'aria-labelledby': 'status-title' },
    el('h2', { id: 'status-title', class: 'sr-only' }, 'Estimated status'),
    el('div', { class: 'status-hero' },
      el('div', {},
        el('div', { class: 'muted small' }, 'Estimated status'),
        el('div', { class: `status-big level-${est.level}` }, est.label)),
      statusBadge({ level: est.level, label: `${LEVEL_LABEL[est.level]} conditions` }),
      est.status !== 'unknown' ? el('span', { class: 'muted small' }, `${Math.round(est.confidence * 100)}% agreement`) : null),
    bar,
    el('p', { class: 'muted small', style: 'margin:0' },
      est.status === 'unknown'
        ? `No valid reports in the last ${ttl} minutes, so the status is Unknown.`
        : `Based on ${est.activeReports} active report${est.activeReports > 1 ? 's' : ''}; newest ${timeAgo(est.newestAgeMinutes)}. Newer and confirmed reports count more; reports older than ${ttl} min are excluded.`));
}

// ---------- Reports ----------
function voteButtons(r) {
  if (r.expired || r.hidden) {
    return el('span', {}, `👍 ${r.confirms} · 👎 ${r.disputes}`);
  }
  const blocked = !r.isMine && state.data.viewerHasActiveReport;
  const disabled = r.isMine || blocked;
  const title = r.isMine ? "You can't vote on your own report"
    : blocked ? "You have an active report here, so you can't vote on this resource's reports" : null;
  const mk = (kind, icon, text, count) => el('button', {
    class: `vote-btn ${kind}`, type: 'button', 'aria-pressed': String(r.myVote === kind), disabled, title,
    'aria-label': `${text} (${count})`, onclick: () => vote(r, kind),
  }, icon, ` ${text} `, el('b', {}, String(count)));
  return [mk('confirm', '👍', 'Confirm', r.confirms), mk('dispute', '👎', 'Dispute', r.disputes),
    r.isMine ? el('span', { class: 'tag' }, 'Your report') : null];
}

function votingNote() {
  if (!state.data.viewerHasActiveReport) return null;
  return el('p', { class: 'hint', style: 'margin:0 0 .75rem' },
    "You have an active report on this resource, so you can't confirm or dispute its other reports (one person shouldn't count twice).");
}

function reportItem(r) {
  const cat = state.data.resource.category;
  const level = conditionLevel(cat, r.condition);
  const isAdmin = state.user && state.user.role === 'admin';
  return el('li', { class: `report${r.expired ? ' is-expired' : ''}${r.hidden ? ' is-hidden' : ''}`, id: `report-${r.id}` },
    el('div', { class: 'report-head' },
      el('span', { class: `badge badge--${level}` }, el('span', { class: 'dot', 'aria-hidden': 'true' }), conditionLabel(state.meta, cat, r.condition)),
      el('span', { class: 'muted small' },
        el('time', { datetime: r.createdAt, title: new Date(r.createdAt).toLocaleString() }, timeAgo(r.ageMinutes)), ` · by ${r.author}`)),
    r.comment ? el('p', { class: 'report-comment' }, r.comment) : null, // textContent only: safe rendering
    el('div', { class: 'report-foot' },
      voteButtons(r),
      r.expired ? el('span', { class: 'tag' }, 'Expired · not counted') : null,
      r.hidden ? el('span', { class: 'tag tag--inactive' }, 'Hidden by moderator') : null,
      isAdmin ? el('button', { class: 'btn btn--ghost btn--sm', type: 'button', onclick: () => moderate(r) }, r.hidden ? 'Unhide' : 'Hide') : null));
}

function reportsSection() {
  const { activeReports, history } = state.data;
  const list = state.tab === 'active' ? activeReports : history;
  const tab = (key, label, count) => el('button', {
    role: 'tab', type: 'button', 'aria-selected': String(state.tab === key), id: `tab-${key}`, 'aria-controls': 'report-panel',
    onclick: () => { state.tab = key; renderReports(); },
  }, `${label} (${count})`);

  return el('section', { class: 'card section', id: 'reports', 'aria-labelledby': 'reports-title' },
    el('h2', { id: 'reports-title' }, 'Reports'),
    el('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Report lists' }, tab('active', 'Latest valid', activeReports.length), tab('history', 'Full history', history.length)),
    el('div', { id: 'report-panel', role: 'tabpanel', 'aria-labelledby': `tab-${state.tab}` },
      votingNote(),
      list.length ? el('ul', { class: 'report-list' }, list.map(reportItem))
        : el('div', { class: 'empty' }, state.tab === 'active' ? 'No valid reports right now. Be the first to report!' : 'No reports yet.')));
}

function renderReports() {
  $('#reports').replaceWith(reportsSection());
}

// ---------- Report form ----------
function formSection() {
  const { resource, conditions, cooldownMinutes } = state.data;
  if (!resource.is_active) {
    return el('section', { class: 'card' }, el('h2', {}, 'Report conditions'), el('p', { class: 'muted' }, 'This resource is inactive and is not accepting reports.'));
  }
  const errorBox = el('div', { id: 'report-error' });
  const counter = el('span', { class: 'hint', id: 'comment-count' }, '0 / 280');
  const textarea = el('textarea', { id: 'comment', name: 'comment', maxlength: '280', placeholder: 'Anything others should know? (optional)', 'aria-describedby': 'comment-count' });
  textarea.addEventListener('input', () => { counter.textContent = `${textarea.value.length} / 280`; });

  const form = el('form', { id: 'report-form', novalidate: true },
    errorBox,
    el('fieldset', {},
      el('legend', {}, `How is the ${categoryLabel(state.meta, resource.category).toLowerCase()} right now?`),
      el('div', { class: 'choice-group' }, conditions.map((c, i) =>
        el('label', { class: 'choice' }, el('input', { type: 'radio', name: 'condition', value: c.code, required: i === 0 }), el('span', {}, c.label))))),
    el('div', { class: 'field' }, el('label', { for: 'comment' }, 'Comment'), textarea, counter),
    el('button', { class: 'btn btn--primary btn--block', type: 'submit', id: 'report-submit' }, state.user ? 'Submit report' : 'Sign in to report'),
    !state.user ? el('p', { class: 'hint', style: 'margin-top:.5rem' }, 'You need an account to submit reports.') : null,
    cooldownMinutes > 0 ? el('p', { class: 'hint', style: 'margin-top:.5rem' }, `You reported here recently. You can report again in ${cooldownMinutes} min.`) : null);

  form.addEventListener('submit', submitReport);
  return el('section', { class: 'card', id: 'report-card', 'aria-labelledby': 'report-title' }, el('h2', { id: 'report-title' }, 'Report conditions'), form);
}

async function submitReport(e) {
  e.preventDefault();
  if (!state.user) return goToLogin(); // visitors are redirected to sign in
  const form = e.currentTarget;
  const errorBox = $('#report-error');
  errorBox.replaceChildren();
  const condition = form.elements.condition.value;
  if (!condition) {
    errorBox.replaceChildren(el('div', { class: 'alert alert--error', role: 'alert' }, 'Choose a condition first.'));
    return;
  }
  const btn = $('#report-submit');
  btn.disabled = true;
  btn.textContent = 'Submitting…';
  try {
    await api(`/api/resources/${id}/reports`, { method: 'POST', body: { condition, comment: form.elements.comment.value } });
    toast('Thanks! Your report was added.', 'success');
    notify();
    form.reset(); // clears the comment so the form is re-rendered fresh
    state.tab = 'active';
    await load({ quiet: true });
  } catch (err) {
    if (err.status === 401) return goToLogin();
    errorBox.replaceChildren(el('div', { class: 'alert alert--error', role: 'alert' }, err.message));
    btn.disabled = false;
    btn.textContent = 'Submit report';
  }
}

// ---------- Actions ----------
async function vote(report, kind) {
  if (!state.user) return goToLogin();
  try {
    const res = kind === report.myVote
      ? await api(`/api/reports/${report.id}/vote`, { method: 'DELETE' }) // clicking the active vote withdraws it
      : await api(`/api/reports/${report.id}/vote`, { method: 'PUT', body: { vote: kind } });
    for (const list of [state.data.activeReports, state.data.history]) {
      const r = list.find((x) => x.id === report.id);
      if (r) Object.assign(r, { confirms: res.confirms, disputes: res.disputes, myVote: res.myVote });
    }
    state.data.estimate = res.estimate;
    notify();
    $('#status').replaceWith(statusSection());
    renderReports();
  } catch (err) {
    if (err.status === 401) return goToLogin();
    toast(err.message, 'error');
  }
}

async function moderate(report) {
  try {
    await api(`/api/reports/${report.id}`, { method: 'PATCH', body: { hidden: !report.hidden } });
    toast(report.hidden ? 'Report restored.' : 'Report hidden.', 'success');
    await load({ quiet: true });
  } catch (err) {
    toast(err.message, 'error');
  }
}

// ---------- Page ----------
function render() {
  const { resource } = state.data;
  document.title = `${resource.name} · Campus Pulse`;
  const features = resource.features.length ? resource.features.map((f) => el('span', { class: 'tag' }, featureLabel(state.meta, resource.category, f))) : el('span', { class: 'muted' }, 'None listed');

  root.replaceChildren(
    el('nav', { class: 'small', style: 'padding-top:1.25rem', 'aria-label': 'Breadcrumb' }, el('a', { href: '/' }, '← All resources')),
    el('div', { class: 'page-head', style: 'padding-top:.75rem' },
      el('div', { class: 'muted' }, CATEGORY_ICON[resource.category], ' ', categoryLabel(state.meta, resource.category), ' · ', resource.building),
      el('h1', {}, resource.name, resource.is_active ? null : el('span', { class: 'tag tag--inactive', style: 'margin-left:.5rem;vertical-align:middle' }, 'Inactive')),
      el('p', {}, resource.description)),
    el('div', { class: 'detail-layout' },
      el('div', {},
        statusSection(),
        el('div', { class: 'facts' },
          el('div', { class: 'fact' }, el('b', {}, 'Building'), resource.building),
          el('div', { class: 'fact' }, el('b', {}, 'Capacity'), resource.capacity ?? '—'),
          el('div', { class: 'fact' }, el('b', {}, 'Status level'), LEVEL_LABEL[state.data.estimate.level])),
        el('div', { class: 'section' }, el('div', { class: 'label', style: 'margin-bottom:.4rem' }, 'Features'), el('div', { class: 'choice-group' }, features)),
        reportsSection()),
      formSection()));
}

async function load({ quiet = false } = {}) {
  try {
    state.data = await api(`/api/resources/${id}`);
    if (quiet && $('#report-card')) {
      // refresh in place without losing a half-typed comment
      $('#status').replaceWith(statusSection());
      renderReports();
      const typing = $('#comment') && $('#comment').value;
      if (!typing) $('#report-card').replaceWith(formSection());
      const facts = document.querySelectorAll('.fact');
      if (facts[2]) facts[2].lastChild.textContent = LEVEL_LABEL[state.data.estimate.level];
    } else {
      render();
    }
  } catch (err) {
    if (!quiet) showError(root, err, () => load());
  }
}

async function init() {
  initNav();
  if (!id) return showError(root, new Error('No resource selected.'));
  [state.user, state.meta] = await Promise.all([getMe(), getMeta()]);
  await load();
  setInterval(() => { if (!document.hidden) load({ quiet: true }); }, 30000);
}

init();
