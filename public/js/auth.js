// Sign in / sign up forms (spec 2)
import { api, el, $, initNav, setFieldErrors } from './common.js';

function safeNext() {
  const next = new URLSearchParams(location.search).get('next') || '/';
  // only allow same-site relative paths (prevents open redirects)
  return next.startsWith('/') && !next.startsWith('//') ? next : '/';
}

function showFormError(msg) {
  $('#form-error').replaceChildren(msg ? el('div', { class: 'alert alert--error', role: 'alert' }, msg) : '');
}

function clientValidate(form) {
  const errors = {};
  for (const input of form.querySelectorAll('input[required]')) {
    if (!input.value.trim()) errors[input.name] = `${input.labels[0].textContent} is required.`;
    else if (input.type === 'email' && input.validity.patternMismatch) errors[input.name] = 'Use your AUB student email, e.g. abc12@mail.aub.edu.';
    else if (input.type === 'email' && !input.validity.valid) errors[input.name] = 'Enter a valid email address.';
    else if (input.minLength > 0 && input.value.length < input.minLength) errors[input.name] = `Must be at least ${input.minLength} characters.`;
  }
  return errors;
}

function goVerify(email, sent) {
  const p = new URLSearchParams({ email, next: safeNext() });
  if (sent) p.set('sent', '1');
  location.href = `/verify.html?${p}`;
}

async function handle(form, endpoint) {
  showFormError('');
  const errors = clientValidate(form);
  setFieldErrors(form, errors);
  if (Object.keys(errors).length) return;

  const btn = form.querySelector('button[type="submit"]');
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Please wait…';
  try {
    const body = Object.fromEntries(new FormData(form));
    const res = await api(endpoint, { method: 'POST', body });
    if (res.needsVerification) return goVerify(res.email, true); // sign-up: code just emailed
    location.href = safeNext();
  } catch (err) {
    if (err.body.needsVerification) return goVerify(err.body.email, false); // login before verifying
    showFormError(err.message);
    setFieldErrors(form, err.body.fields || {});
    btn.disabled = false;
    btn.textContent = label;
  }
}

initNav();
const login = $('#login-form');
const register = $('#register-form');
if (login) {
  login.addEventListener('submit', (e) => { e.preventDefault(); handle(login, '/api/auth/login'); });
  if (new URLSearchParams(location.search).get('next')) $('#form-error').replaceChildren(el('div', { class: 'alert alert--info' }, 'Please sign in to continue.'));
  const link = $('#register-link');
  if (link) link.href = `/register.html${location.search}`;
}
if (register) register.addEventListener('submit', (e) => { e.preventDefault(); handle(register, '/api/auth/register'); });
