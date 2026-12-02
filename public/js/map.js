// Creative extension: interactive campus map.
// Each building is colored by the average current score of its resources;
// clicking (or pressing Enter/Space on) a building filters the directory.
import { el, svgEl } from './common.js';

const LAYOUT = {
  'Jafet Library': { x: 28, y: 34, w: 118, h: 62 },
  'Nicely Hall': { x: 180, y: 30, w: 128, h: 52 },
  'West Hall': { x: 28, y: 132, w: 92, h: 74 },
  Bechtel: { x: 156, y: 120, w: 84, h: 86 },
  OSB: { x: 262, y: 112, w: 72, h: 72 },
  'Hostler Center': { x: 110, y: 238, w: 196, h: 40 },
};

const COLORS = { favorable: 'var(--fav)', mixed: 'var(--mix)', unfavorable: 'var(--unf)', unknown: 'var(--unk)' };

function levelFor(avg) {
  if (avg === null) return 'unknown';
  if (avg >= 0.67) return 'favorable';
  if (avg <= 0.33) return 'unfavorable';
  return 'mixed';
}

/** Summarize resources per building: count and average known score. */
export function buildingStats(resources) {
  const stats = {};
  for (const r of resources) {
    const s = (stats[r.building] ||= { count: 0, known: 0, sum: 0 });
    s.count += 1;
    if (r.estimate && r.estimate.score !== null) { s.known += 1; s.sum += r.estimate.score; }
  }
  for (const s of Object.values(stats)) s.level = levelFor(s.known ? s.sum / s.known : null);
  return stats;
}

export function renderMap(container, { stats, selected, onSelect }) {
  const svg = svgEl('svg', { viewBox: '0 0 360 300', class: 'campus-map', role: 'group', 'aria-label': 'Campus map. Select a building to filter resources.' });

  // scenery
  svg.append(
    svgEl('rect', { x: 0, y: 0, width: 360, height: 300, style: 'fill:var(--map-ground)' }),
    svgEl('rect', { x: 0, y: 284, width: 360, height: 16, style: 'fill:var(--map-sea)' }),
    svgEl('text', { x: 350, y: 295, 'text-anchor': 'end', 'font-size': 8, style: 'fill:var(--ink-3);font-family:var(--mono);letter-spacing:.1em' }, 'MEDITERRANEAN'),
    svgEl('ellipse', { cx: 196, cy: 104, rx: 30, ry: 12, style: 'fill:var(--map-tree)' }),
    svgEl('path', { d: 'M10 115 H350 M140 20 V230 M250 95 V230 M60 220 H330', 'stroke-width': 7, fill: 'none', 'stroke-linecap': 'round', style: 'stroke:var(--map-path)' }),
    svgEl('circle', { cx: 330, cy: 40, r: 10, style: 'fill:var(--map-tree)' }),
    svgEl('circle', { cx: 345, cy: 62, r: 7, style: 'fill:var(--map-tree)' }),
    svgEl('circle', { cx: 20, cy: 250, r: 9, style: 'fill:var(--map-tree)' })
  );

  for (const [name, box] of Object.entries(LAYOUT)) {
    const s = stats[name] || { count: 0, level: 'unknown' };
    const isSel = selected === name;
    const label = `${name}: ${s.count} resource${s.count === 1 ? '' : 's'}, overall ${s.level}${isSel ? ', selected' : ''}`;
    const g = svgEl('g', {
      class: `building${isSel ? ' is-selected' : ''}${selected && !isSel ? ' is-dim' : ''}`,
      tabindex: 0, role: 'button', 'aria-pressed': String(isSel), 'aria-label': label,
    },
    svgEl('title', {}, label),
    svgEl('rect', { x: box.x, y: box.y, width: box.w, height: box.h, rx: 4, 'stroke-width': 2, style: `fill:${COLORS[s.level]};stroke:var(--line)` }),
    svgEl('text', { x: box.x + box.w / 2, y: box.y + box.h / 2 - 2, 'text-anchor': 'middle', 'font-size': 11, 'font-weight': 700, style: 'fill:var(--on-status)' }, name),
    svgEl('text', { x: box.x + box.w / 2, y: box.y + box.h / 2 + 12, 'text-anchor': 'middle', 'font-size': 9, style: 'fill:var(--on-status);font-family:var(--mono);opacity:.85' }, `${s.count} resource${s.count === 1 ? '' : 's'}`));

    const choose = () => onSelect(isSel ? '' : name);
    g.addEventListener('click', choose);
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(); }
    });
    svg.append(g);
  }

  const legend = el('div', { class: 'map-legend', 'aria-hidden': 'true' },
    ...Object.entries(COLORS).map(([lvl, c]) => el('span', {}, el('i', { style: `background:${c}` }), lvl[0].toUpperCase() + lvl.slice(1))));

  container.replaceChildren(svg, legend);
}
