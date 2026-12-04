// Resource directory (spec 3) + campus map (spec 11)
import { api, el, $, initNav, getMeta, statusBadge, timeAgo, showError, categoryLabel, CATEGORY_ICON } from './common.js';
import { renderMap, buildingStats } from './map.js';

const state = { q: '', category: '', building: '', resources: [], meta: null };
let requestSeq = 0;

function readUrl() {
  const p = new URLSearchParams(location.search);
  state.q = p.get('q') || '';
  state.category = p.get('category') || '';
  state.building = p.get('building') || '';
}

function writeUrl() {
  const p = new URLSearchParams();
  if (state.q) p.set('q', state.q);
  if (state.category) p.set('category', state.category);
  if (state.building) p.set('building', state.building);
  const qs = p.toString();
  history.replaceState(null, '', qs ? `?${qs}` : location.pathname);
}

function card(r) {
  const est = r.estimate;
  return el('a', { class: 'resource-card', href: `/resource.html?id=${r.id}`, 'data-level': est.level },
    el('div', { class: 'meta' },
      el('span', { class: 'cat-icon', 'aria-hidden': 'true' }, CATEGORY_ICON[r.category]),
      el('span', {}, categoryLabel(state.meta, r.category)), el('span', { 'aria-hidden': 'true' }, '·'), el('span', {}, r.building)),
    el('h3', {}, r.name),
    el('div', {}, statusBadge(est), r.is_active ? null : el('span', { class: 'tag tag--inactive', style: 'margin-left:.4rem' }, 'Inactive')),
    el('div', { class: 'foot' },
      el('span', {}, est.activeReports
        ? `${est.activeReports} report${est.activeReports > 1 ? 's' : ''} · latest ${timeAgo(est.newestAgeMinutes)}`
        : 'No active reports')));
}

function render() {
  const results = $('#results');
  const visible = state.building ? state.resources.filter((r) => r.building === state.building) : state.resources;

  const meta = $('#result-meta');
  meta.replaceChildren(...[
    el('span', {}, `${visible.length} resource${visible.length === 1 ? '' : 's'}`),
    state.building
      ? el('span', { class: 'active-filter' }, state.building,
        el('button', { type: 'button', 'aria-label': `Clear building filter ${state.building}`, onclick: () => selectBuilding('') }, '×'))
      : null].filter(Boolean));

  if (!visible.length) {
    results.replaceChildren(el('div', { class: 'empty' }, el('p', {}, 'No resources match your search.'),
      el('button', { class: 'btn btn--ghost btn--sm', type: 'button', onclick: clearAll }, 'Clear filters')));
  } else {
    results.replaceChildren(el('div', { class: 'resource-grid' }, visible.map(card)));
  }

  renderMap($('#map'), { stats: buildingStats(state.resources), selected: state.building, onSelect: selectBuilding });
}

function selectBuilding(name) {
  state.building = name;
  writeUrl();
  render();
}

function clearAll() {
  state.q = ''; state.category = ''; state.building = '';
  $('#q').value = ''; $('#category').value = '';
  writeUrl();
  load();
}

async function load({ quiet = false } = {}) {
  const seq = ++requestSeq;
  const results = $('#results');
  if (!quiet) results.replaceChildren(el('div', { class: 'resource-grid' }, [1, 2, 3, 4].map(() => el('div', { class: 'skeleton', 'aria-hidden': 'true' }))));
  const p = new URLSearchParams();
  if (state.q) p.set('q', state.q);
  if (state.category) p.set('category', state.category);
  try {
    const data = await api(`/api/resources?${p}`);
    if (seq !== requestSeq) return; // a newer request superseded this one
    state.resources = data.resources;
    render();
  } catch (err) {
    if (seq === requestSeq && !quiet) showError(results, err, () => load());
  }
}

function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

async function init() {
  initNav();
  readUrl();
  try {
    state.meta = await getMeta();
  } catch (err) {
    showError($('#results'), err, () => location.reload());
    return;
  }
  const sel = $('#category');
  for (const [code, c] of Object.entries(state.meta.categories)) sel.append(el('option', { value: code }, c.label));
  sel.value = state.category;
  $('#q').value = state.q;

  $('#filters').addEventListener('submit', (e) => e.preventDefault());
  $('#q').addEventListener('input', debounce((e) => { state.q = e.target.value.trim(); writeUrl(); load(); }, 250));
  sel.addEventListener('change', (e) => { state.category = e.target.value; writeUrl(); load(); });

  await load();
  // keep statuses fresh without a page reload
  setInterval(() => { if (!document.hidden) load({ quiet: true }); }, 30000);
}

init();
