// Shared front-end helpers: Fetch wrapper, session state, navigation, safe DOM building.

export class ApiError extends Error {
  constructor(status, body) {
    super((body && body.error) || `Request failed (${status})`);
    this.status = status;
    this.body = body || {};
  }
}

export async function api(path, { method = 'GET', body } = {}) {
  const opts = { method, headers: { Accept: 'application/json' }, credentials: 'same-origin' };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(path, opts);
  } catch {
    throw new ApiError(0, { error: 'Network error. Check your connection and try again.' });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

// Build DOM nodes safely. Strings become text nodes, never HTML.
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (v === true) node.setAttribute(k, '');
    else node.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

export function svgEl(tag, attrs = {}, ...children) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined) continue;
    if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

export const $ = (sel, root = document) => root.querySelector(sel);

export function timeAgo(minutes) {
  if (minutes === null || minutes === undefined) return 'no recent reports';
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min ago` : `${h} h ago`;
}

export const LEVEL_LABEL = { favorable: 'Favorable', mixed: 'Mixed', unfavorable: 'Unfavorable', unknown: 'Unknown' };

export function statusBadge(estimate) {
  const level = estimate ? estimate.level : 'unknown';
  const label = estimate ? estimate.label : 'Unknown';
  return el('span', { class: `badge badge--${level}`, title: `${LEVEL_LABEL[level]} conditions` }, el('span', { class: 'dot', 'aria-hidden': 'true' }), label);
}

// ---------- Session ----------
let mePromise = null;
export function getMe(force = false) {
  if (!mePromise || force) mePromise = api('/api/auth/me').then((d) => d.user).catch(() => null);
  return mePromise;
}

let metaPromise = null;
export function getMeta() {
  if (!metaPromise) metaPromise = api('/api/meta');
  return metaPromise;
}

export function goToLogin() {
  const next = location.pathname + location.search;
  location.href = `/login.html?next=${encodeURIComponent(next)}`;
}

// ---------- Toasts / messages ----------
export function toast(message, type = 'info') {
  let region = $('#toasts');
  if (!region) {
    region = el('div', { id: 'toasts', class: 'toasts', role: 'status', 'aria-live': 'polite' });
    document.body.append(region);
  }
  const t = el('div', { class: `toast toast--${type}` }, message);
  region.append(t);
  setTimeout(() => t.classList.add('toast--out'), 3500);
  setTimeout(() => t.remove(), 4000);
}

export function showError(container, err, retry) {
  container.replaceChildren(
    el('div', { class: 'alert alert--error', role: 'alert' },
      el('strong', {}, 'Something went wrong. '),
      err.message || String(err),
      retry ? el('button', { class: 'btn btn--ghost btn--sm', type: 'button', onclick: retry }, 'Retry') : null)
  );
}

export function loading(container, text = 'Loading…') {
  container.replaceChildren(el('div', { class: 'loading', role: 'status' }, el('span', { class: 'spinner', 'aria-hidden': 'true' }), text));
}

// Show server-side field errors next to form inputs
export function setFieldErrors(form, fields = {}) {
  form.querySelectorAll('.field-error').forEach((n) => n.remove());
  form.querySelectorAll('[aria-invalid]').forEach((n) => n.removeAttribute('aria-invalid'));
  for (const [name, msg] of Object.entries(fields)) {
    const input = form.elements[name];
    if (!input) continue;
    const id = `${input.id || name}-error`;
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', id);
    (input.closest('.field') || input.parentElement).append(el('p', { class: 'field-error', id }, msg));
  }
}

// ---------- Navigation ----------
const LINKS = [
  { href: '/', label: 'Directory', match: ['/', '/index.html', '/resource.html'] },
  { href: '/dashboard.html', label: 'Dashboard', match: ['/dashboard.html', '/dashboard'] },
  { href: '/recommend.html', label: 'Find a spot', match: ['/recommend.html', '/recommend'] },
];

export async function initNav() {
  const header = $('#site-header');
  if (!header) return;
  const user = await getMe();
  const links = [...LINKS];
  if (user && user.role === 'admin') links.push({ href: '/admin.html', label: 'Admin', match: ['/admin.html', '/admin'] });

  const menuId = 'nav-menu';
  const toggle = el('button', { class: 'nav-toggle', type: 'button', 'aria-expanded': 'false', 'aria-controls': menuId },
    el('span', { class: 'sr-only' }, 'Menu'), el('span', { class: 'bars', 'aria-hidden': 'true' }));

  const list = el('ul', { class: 'nav-links' },
    links.map((l) => el('li', {}, el('a', { href: l.href, 'aria-current': l.match.includes(location.pathname) ? 'page' : null }, l.label))));

  const account = el('div', { class: 'nav-account' });
  if (user) {
    account.append(
      el('span', { class: 'nav-user' }, el('span', { class: 'avatar', 'aria-hidden': 'true' }, user.name.charAt(0).toUpperCase()), user.name,
        user.role === 'admin' ? el('span', { class: 'role-chip' }, 'admin') : null),
      el('button', {
        class: 'btn btn--ghost btn--sm', type: 'button',
        onclick: async () => { await api('/api/auth/logout', { method: 'POST', body: {} }); location.href = '/'; },
      }, 'Sign out'));
  } else {
    account.append(
      el('a', { class: 'btn btn--ghost btn--sm', href: `/login.html?next=${encodeURIComponent(location.pathname + location.search)}` }, 'Sign in'),
      el('a', { class: 'btn btn--primary btn--sm', href: '/register.html' }, 'Sign up'));
  }

  const menu = el('div', { class: 'nav-menu', id: menuId }, list, account);
  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') === 'true';
    toggle.setAttribute('aria-expanded', String(!open));
    menu.classList.toggle('is-open', !open);
  });

  header.replaceChildren(
    el('nav', { class: 'nav container', 'aria-label': 'Main' },
      el('a', { class: 'brand', href: '/' }, el('span', { class: 'brand-mark', 'aria-hidden': 'true' }), 'Campus', el('b', {}, 'Pulse')),
      toggle, menu));
}

export function categoryLabel(meta, code) {
  return (meta.categories[code] && meta.categories[code].label) || code;
}

export function conditionLabel(meta, category, code) {
  const c = meta.categories[category] && meta.categories[category].conditions.find((x) => x.code === code);
  return c ? c.label : code;
}

export function featureLabel(meta, category, code) {
  return (meta.categories[category] && meta.categories[category].features[code]) || code;
}

export const CATEGORY_ICON = { study_area: '📚', computer_lab: '💻', printer: '🖨️', cafeteria: '☕' };
