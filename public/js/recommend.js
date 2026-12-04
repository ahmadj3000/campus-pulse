// Recommendation engine UI (spec 9)
import { api, el, $, initNav, getMeta, statusBadge, timeAgo, showError, loading, CATEGORY_ICON } from './common.js';

let meta = null;
const form = $('#rec-form');
const out = $('#rec-results');

function renderPrefs(category, selected) {
  const prefs = meta.preferences[category] || [];
  $('#pref-choices').replaceChildren(...prefs.map((p, i) =>
    el('label', { class: 'choice' },
      el('input', { type: 'radio', name: 'preference', value: p.code, checked: selected ? selected === p.code : i === 0 }),
      el('span', {}, p.label))));
}

function resultCard(r) {
  const unknown = r.status === 'unknown';
  return el('li', { class: `card rec-item${unknown ? ' is-unknown' : ''}` },
    el('div', { class: 'rank', 'aria-label': `Rank ${r.rank}` }, `#${r.rank}`),
    el('div', {},
      el('h3', { style: 'margin:0' }, el('a', { href: `/resource.html?id=${r.id}` }, r.name)),
      el('div', { class: 'muted small', style: 'margin:.2rem 0 .4rem' }, r.building, ' · ',
        r.newestAgeMinutes !== null ? `freshest report ${timeAgo(r.newestAgeMinutes)}` : 'no reports in the last 120 min'),
      statusBadge({ level: r.level, label: r.statusLabel }),
      el('ul', { class: 'explain' }, r.explanation.map((x) => el('li', {}, x)))),
    el('div', { class: 'score-ring', style: `--p:${r.score}`, role: 'img', 'aria-label': `Score ${r.score} out of 100` }, el('span', {}, String(r.score))));
}

async function submit(e) {
  if (e) e.preventDefault();
  const fd = new FormData(form);
  const params = new URLSearchParams({ category: fd.get('category'), building: fd.get('building'), preference: fd.get('preference') || '' });
  history.replaceState(null, '', `?${params}`);
  loading(out, 'Ranking resources…');
  try {
    const data = await api(`/api/recommendations?${params}`);
    if (!data.results.length) {
      out.replaceChildren(el('div', { class: 'empty' }, 'No active resources in this category.'));
      return;
    }
    out.replaceChildren(
      el('p', { class: 'muted' }, `${data.results.length} matching resources, best first. Scores are out of 100.`),
      el('ol', { class: 'grid', style: 'list-style:none;padding:0;margin:0' }, data.results.map(resultCard)));
  } catch (err) {
    showError(out, err, submit);
  }
}

async function init() {
  initNav();
  try {
    meta = await getMeta();
  } catch (err) {
    return showError(out, err, () => location.reload());
  }
  const qs = new URLSearchParams(location.search);
  const initialCat = meta.categories[qs.get('category')] ? qs.get('category') : 'study_area';

  $('#cat-choices').replaceChildren(...Object.entries(meta.categories).map(([code, c]) =>
    el('label', { class: 'choice' },
      el('input', { type: 'radio', name: 'category', value: code, checked: code === initialCat }),
      el('span', {}, CATEGORY_ICON[code], ' ', c.label))));
  const b = $('#building');
  for (const name of meta.buildings) b.append(el('option', { value: name }, name));
  if (meta.buildings.includes(qs.get('building'))) b.value = qs.get('building');
  renderPrefs(initialCat, qs.get('preference'));

  $('#cat-choices').addEventListener('change', (e) => renderPrefs(e.target.value));
  form.addEventListener('submit', submit);
  if (qs.get('category')) submit();
}

init();
