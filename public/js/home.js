// Home page: interactive campus map (spec 11). The directory list (spec 3) will be added next to it.
import { api, el, $, initNav, statusBadge, showError } from './common.js';
import { renderMap, buildingStats } from './map.js';

let resources = [];
let selected = new URLSearchParams(location.search).get('building') || '';

function renderSelection() {
  const box = $('#selection');
  if (!selected) return box.replaceChildren(el('p', { class: 'muted' }, 'No building selected.'));
  const here = resources.filter((r) => r.building === selected);
  box.replaceChildren(
    el('h3', {}, `${selected}: ${here.length} resource${here.length === 1 ? '' : 's'}`),
    el('ul', { class: 'mini-list' }, here.map((r) => el('li', {}, el('span', {}, r.name), statusBadge(r.estimate)))));
}

function render() {
  renderMap($('#map'), {
    stats: buildingStats(resources),
    selected,
    onSelect: (name) => {
      selected = name;
      const p = new URLSearchParams(location.search);
      if (name) p.set('building', name); else p.delete('building');
      history.replaceState(null, '', p.toString() ? `?${p}` : location.pathname);
      render();
    },
  });
  renderSelection();
}

async function load() {
  try {
    resources = (await api('/api/resources')).resources;
    render();
  } catch (err) {
    showError($('#map'), err, load);
  }
}

initNav();
load();
setInterval(() => { if (!document.hidden) load(); }, 30000);
