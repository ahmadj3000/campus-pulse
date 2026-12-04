// Dashboard (spec 6): live aggregate stats + SVG charts, refreshed with Fetch (no page reload).
import { api, el, svgEl, $, initNav, getMeta, timeAgo, showError, categoryLabel, CATEGORY_ICON } from './common.js';

const root = $('#dash-root');
const LEVELS = ['favorable', 'mixed', 'unfavorable', 'unknown'];
const COLORS = { favorable: 'var(--fav)', mixed: 'var(--mix)', unfavorable: 'var(--unf)', unknown: 'var(--unk)' };
let meta = null;
let previous = null;

function stat(key, value, label) {
  const changed = previous && previous[key] !== value;
  return el('div', { class: `card stat${changed ? ' flash' : ''}` }, el('b', {}, String(value)), el('span', {}, label));
}

// Stacked horizontal bars: status mix per category
function categoryChart(byCategory) {
  const cats = Object.keys(byCategory);
  const W = 520, rowH = 34, left = 120, top = 8, barW = W - left - 40;
  const H = top + cats.length * rowH + 30;
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-labelledby': 'cat-chart-title cat-chart-desc' },
    svgEl('title', { id: 'cat-chart-title' }, 'Current status by category'),
    svgEl('desc', { id: 'cat-chart-desc' }, cats.map((c) => `${categoryLabel(meta, c)}: ${LEVELS.map((l) => `${byCategory[c][l]} ${l}`).join(', ')}`).join('; ')));

  const max = Math.max(1, ...cats.map((c) => LEVELS.reduce((n, l) => n + byCategory[c][l], 0)));
  cats.forEach((c, i) => {
    const y = top + i * rowH;
    svg.append(svgEl('text', { x: left - 10, y: y + 17, 'text-anchor': 'end' }, `${CATEGORY_ICON[c]} ${categoryLabel(meta, c)}`));
    let x = left;
    for (const l of LEVELS) {
      const n = byCategory[c][l];
      if (!n) continue;
      const w = (n / max) * barW;
      svg.append(svgEl('rect', { x, y: y + 4, width: Math.max(w - 2, 1), height: 20, rx: 2, style: `fill:${COLORS[l]}` },
        svgEl('title', {}, `${categoryLabel(meta, c)} – ${l}: ${n}`)));
      if (w > 18) svg.append(svgEl('text', { x: x + w / 2 - 1, y: y + 18, 'text-anchor': 'middle', 'font-weight': 700, style: 'fill:var(--on-status)' }, String(n)));
      x += w;
    }
  });
  // legend
  let lx = left;
  for (const l of LEVELS) {
    svg.append(svgEl('rect', { x: lx, y: H - 16, width: 10, height: 10, rx: 2, style: `fill:${COLORS[l]}` }), svgEl('text', { x: lx + 14, y: H - 7 }, l));
    lx += 95;
  }
  return svg;
}

// Column chart: number of reports per 15-minute window over the last 2 hours
function activityChart(activity) {
  const W = 520, H = 200, left = 30, bottom = 28, top = 10;
  const max = Math.max(1, ...activity.map((a) => a.count));
  const colW = (W - left - 10) / activity.length;
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-labelledby': 'act-title act-desc' },
    svgEl('title', { id: 'act-title' }, 'Reports in the last 2 hours'),
    svgEl('desc', { id: 'act-desc' }, activity.map((a) => `${a.minutesAgo - 15}–${a.minutesAgo} min ago: ${a.count}`).join('; ')));
  const plotH = H - bottom - top;
  for (let t = 0; t <= max; t += Math.max(1, Math.ceil(max / 4))) {
    const y = top + plotH - (t / max) * plotH;
    svg.append(svgEl('line', { x1: left, x2: W - 10, y1: y, y2: y, style: 'stroke:var(--chart-grid)' }), svgEl('text', { x: left - 6, y: y + 4, 'text-anchor': 'end' }, String(t)));
  }
  activity.forEach((a, i) => {
    const h = (a.count / max) * plotH;
    const x = left + i * colW + 6;
    svg.append(svgEl('rect', { x, y: top + plotH - h, width: colW - 12, height: h, rx: 2, style: `fill:${i === activity.length - 1 ? 'var(--chart-bar-now)' : 'var(--chart-bar)'}` },
      svgEl('title', {}, `${a.minutesAgo - 15}–${a.minutesAgo} min ago: ${a.count} report(s)`)));
    svg.append(svgEl('text', { x: x + (colW - 12) / 2, y: H - 10, 'text-anchor': 'middle' }, a.minutesAgo === 15 ? 'now' : `-${a.minutesAgo - 15}m`));
  });
  return svg;
}

function resourceList(items, empty, limit = 6) {
  if (!items.length) return el('p', { class: 'muted' }, empty);
  return el('ul', { class: 'mini-list' }, items.slice(0, limit).map((r) => el('li', {},
    el('span', {}, el('a', { href: `/resource.html?id=${r.id}` }, r.name), el('br'), el('span', { class: 'muted small' }, `${r.building} · ${timeAgo(r.newestAgeMinutes)}`)),
    el('span', { class: `badge badge--${r.level}` }, el('span', { class: 'dot', 'aria-hidden': 'true' }), r.status))));
}

function render(d) {
  root.replaceChildren(
    el('div', { class: 'grid grid-4 section' },
      stat('activeResources', d.activeResources, 'Active resources'),
      stat('activeReports', d.activeReports, 'Active reports (≤120 min)'),
      stat('observedResources', d.observedResources, 'Resources with recent observations'),
      stat('unknownCount', d.unknownCount, 'Resources with Unknown status')),
    el('div', { class: 'grid grid-2 section' },
      el('section', { class: 'card' }, el('h2', {}, 'Status by category'), categoryChart(d.byCategory)),
      el('section', { class: 'card' }, el('h2', {}, 'Report activity'), activityChart(d.activity))),
    el('div', { class: 'grid grid-3 section' },
      el('section', { class: 'card' }, el('h2', {}, '✅ Looking good'), resourceList(d.favorable, 'No resources with favorable reports right now.')),
      el('section', { class: 'card' }, el('h2', {}, '⚠️ Avoid for now'), resourceList(d.unfavorable, 'Nothing unfavorable reported. Nice!')),
      el('section', { class: 'card' }, el('h2', {}, 'Latest reports'),
        d.latest.length ? el('ul', { class: 'mini-list' }, d.latest.map((r) => el('li', {},
          el('span', {}, el('a', { href: `/resource.html?id=${r.resourceId}` }, r.resourceName), el('br'), el('span', { class: 'muted small' }, `${r.condition} · ${r.author}`)),
          el('span', { class: 'muted small' }, timeAgo(r.ageMinutes))))) : el('p', { class: 'muted' }, 'No active reports.'))),
    el('section', { class: 'card section' }, el('h2', {}, `Recently observed (${d.recentlyObserved.length})`), resourceList(d.recentlyObserved, 'No recent observations.', Infinity)));
  $('#updated').textContent = `Live · updated ${new Date(d.generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
  previous = d;
}

async function load(quiet) {
  try {
    render(await api('/api/dashboard'));
  } catch (err) {
    if (!quiet) showError(root, err, () => load());
  }
}

async function init() {
  initNav();
  meta = await getMeta();
  await load();
  setInterval(() => { if (!document.hidden) load(true); }, 15000);
  // instant refresh when a report or vote happens in another tab
  if ('BroadcastChannel' in window) new BroadcastChannel('campus-pulse').onmessage = () => load(true);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(true); });
}

init();
