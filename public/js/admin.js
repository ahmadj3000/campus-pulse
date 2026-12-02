// Administrator functions (spec 10). The server enforces the admin role on every endpoint used here.
import { api, el, $, initNav, getMeta, getMe, statusBadge, timeAgo, showError, loading, toast, setFieldErrors, categoryLabel } from './common.js';

let meta = null;
let resources = [];
let editingId = null;

// ---------- Tabs ----------
function selectTab(which) {
  for (const [tab, panel] of [['#tab-res', '#panel-res'], ['#tab-rep', '#panel-rep']]) {
    const on = tab === which;
    $(tab).setAttribute('aria-selected', String(on));
    $(panel).hidden = !on;
  }
  if (which === '#tab-rep') loadReports();
}

// ---------- Resources ----------
async function loadResources() {
  const box = $('#res-table');
  loading(box);
  try {
    resources = (await api('/api/resources?all=1')).resources;
    box.replaceChildren(el('table', {},
      el('thead', {}, el('tr', {}, ['Name', 'Category', 'Building', 'Status', 'Active', 'Actions'].map((h) => el('th', { scope: 'col' }, h)))),
      el('tbody', {}, resources.map((r) => el('tr', { class: r.is_active ? '' : 'is-inactive' },
        el('td', {}, el('a', { href: `/resource.html?id=${r.id}` }, r.name)),
        el('td', {}, categoryLabel(meta, r.category)),
        el('td', {}, r.building),
        el('td', {}, statusBadge(r.estimate)),
        el('td', {}, r.is_active ? 'Yes' : el('span', { class: 'tag tag--inactive' }, 'Inactive')),
        el('td', {}, el('div', { class: 'row-actions' },
          el('button', { class: 'btn btn--ghost btn--sm', type: 'button', onclick: () => openDialog(r) }, 'Edit'),
          el('button', { class: `btn btn--sm ${r.is_active ? 'btn--danger' : 'btn--ghost'}`, type: 'button', onclick: () => toggleActive(r) },
            r.is_active ? 'Deactivate' : 'Activate'))))))));
  } catch (err) {
    showError(box, err, loadResources);
  }
}

async function toggleActive(r) {
  try {
    await api(`/api/resources/${r.id}/active`, { method: 'PATCH', body: { is_active: !r.is_active } });
    toast(`${r.name} ${r.is_active ? 'deactivated' : 'activated'}.`, 'success');
    loadResources();
  } catch (err) {
    toast(err.message, 'error');
  }
}

function renderFeatureChoices(category, checked = []) {
  const feats = meta.categories[category] ? meta.categories[category].features : {};
  $('#f-features').replaceChildren(...Object.entries(feats).map(([code, label]) =>
    el('label', { class: 'choice' }, el('input', { type: 'checkbox', name: 'features', value: code, checked: checked.includes(code) }), el('span', {}, label))));
}

function openDialog(r = null) {
  editingId = r ? r.id : null;
  const form = $('#res-form');
  form.reset();
  setFieldErrors(form, {});
  $('#res-form-error').hidden = true;
  $('#res-dialog-title').textContent = r ? `Edit ${r.name}` : 'Add resource';
  form.elements.name.value = r ? r.name : '';
  form.elements.category.value = r ? r.category : 'study_area';
  form.elements.building.value = r ? r.building : meta.buildings[0];
  form.elements.description.value = r ? r.description : '';
  form.elements.capacity.value = r && r.capacity !== null ? r.capacity : '';
  form.elements.is_active.checked = r ? r.is_active : true;
  renderFeatureChoices(form.elements.category.value, r ? r.features : []);
  $('#res-dialog').showModal();
  form.elements.name.focus();
}

async function saveResource(e) {
  e.preventDefault();
  const form = e.currentTarget;
  const body = {
    name: form.elements.name.value,
    category: form.elements.category.value,
    building: form.elements.building.value,
    description: form.elements.description.value,
    capacity: form.elements.capacity.value === '' ? null : Number(form.elements.capacity.value),
    features: [...form.querySelectorAll('input[name="features"]:checked')].map((i) => i.value),
    is_active: form.elements.is_active.checked,
  };
  const btn = $('#res-save');
  btn.disabled = true;
  try {
    if (editingId) await api(`/api/resources/${editingId}`, { method: 'PUT', body });
    else await api('/api/resources', { method: 'POST', body });
    $('#res-dialog').close();
    toast(editingId ? 'Resource updated.' : 'Resource added.', 'success');
    loadResources();
  } catch (err) {
    const box = $('#res-form-error');
    box.textContent = err.message;
    box.hidden = false;
    setFieldErrors(form, err.body.fields || {});
  } finally {
    btn.disabled = false;
  }
}

// ---------- Reports / moderation ----------
async function loadReports() {
  const box = $('#rep-table');
  loading(box);
  try {
    const filter = $('#rep-filter').value;
    const { reports } = await api(`/api/reports${filter ? `?filter=${filter}` : ''}`);
    if (!reports.length) return box.replaceChildren(el('div', { class: 'empty' }, 'No reports match this filter.'));
    box.replaceChildren(el('table', {},
      el('thead', {}, el('tr', {}, ['Resource', 'Condition', 'Comment', 'By', 'When', 'Votes', 'Actions'].map((h) => el('th', { scope: 'col' }, h)))),
      el('tbody', {}, reports.map((r) => el('tr', { class: r.hidden ? 'is-inactive' : '' },
        el('td', {}, el('a', { href: `/resource.html?id=${r.resourceId}` }, r.resourceName)),
        el('td', {}, r.condition, r.hidden ? el('div', {}, el('span', { class: 'tag tag--inactive' }, 'Hidden')) : null),
        el('td', { style: 'max-width:260px;word-break:break-word' }, r.comment || el('span', { class: 'muted' }, '—')),
        el('td', {}, r.author),
        el('td', {}, timeAgo(r.ageMinutes), r.expired ? el('div', {}, el('span', { class: 'tag' }, 'Expired')) : null),
        el('td', {}, `👍 ${r.confirms} · 👎 ${r.disputes}`),
        el('td', {}, el('div', { class: 'row-actions' },
          el('button', { class: 'btn btn--ghost btn--sm', type: 'button', onclick: () => setHidden(r, !r.hidden) }, r.hidden ? 'Unhide' : 'Hide'),
          el('button', { class: 'btn btn--danger btn--sm', type: 'button', onclick: () => removeReport(r) }, 'Delete'))))))));
  } catch (err) {
    showError(box, err, loadReports);
  }
}

async function setHidden(r, hidden) {
  try {
    await api(`/api/reports/${r.id}`, { method: 'PATCH', body: { hidden } });
    toast(hidden ? 'Report hidden. It no longer affects status.' : 'Report restored.', 'success');
    loadReports();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function removeReport(r) {
  if (!window.confirm(`Permanently delete this report on ${r.resourceName}?`)) return;
  try {
    await api(`/api/reports/${r.id}`, { method: 'DELETE' });
    toast('Report deleted.', 'success');
    loadReports();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function init() {
  initNav();
  const [user, m] = await Promise.all([getMe(), getMeta()]);
  meta = m;
  if (!user || user.role !== 'admin') {
    showError($('#res-table'), new Error('Administrator access required.'));
    return;
  }
  const catSel = $('#f-category');
  for (const [code, c] of Object.entries(meta.categories)) catSel.append(el('option', { value: code }, c.label));
  const bSel = $('#f-building');
  for (const b of meta.buildings) bSel.append(el('option', { value: b }, b));
  catSel.addEventListener('change', () => renderFeatureChoices(catSel.value));

  $('#tab-res').addEventListener('click', () => selectTab('#tab-res'));
  $('#tab-rep').addEventListener('click', () => selectTab('#tab-rep'));
  $('#add-resource').addEventListener('click', () => openDialog());
  $('#res-cancel').addEventListener('click', () => $('#res-dialog').close());
  $('#res-form').addEventListener('submit', saveResource);
  $('#rep-filter').addEventListener('change', loadReports);
  loadResources();
}

init();
