// Email verification step of sign-up (code delivered via SQS -> Lambda -> SES)
import { api, el, $, initNav } from './common.js';

const params = new URLSearchParams(location.search);
const email = params.get('email') || '';
const form = $('#verify-form');
const resendBtn = $('#resend');

function safeNext() {
  const next = params.get('next') || '/';
  return next.startsWith('/') && !next.startsWith('//') ? next : '/';
}

function message(text, type = 'error') {
  $('#form-error').replaceChildren(text ? el('div', { class: `alert alert--${type}`, role: type === 'error' ? 'alert' : 'status' }, text) : '');
}

function cooldown(seconds) {
  resendBtn.disabled = true;
  let left = seconds;
  resendBtn.textContent = `Resend code (${left}s)`;
  const t = setInterval(() => {
    left -= 1;
    if (left <= 0) {
      clearInterval(t);
      resendBtn.disabled = false;
      resendBtn.textContent = 'Resend code';
    } else {
      resendBtn.textContent = `Resend code (${left}s)`;
    }
  }, 1000);
}

initNav();
if (!email) {
  location.replace('/register.html');
} else {
  $('#verify-intro').replaceChildren('We sent a 6-digit code to ', el('b', {}, email), '. It expires in 10 minutes.');
  if (params.get('sent') === '1') cooldown(60);
  $('#code').focus();
}

$('#code').addEventListener('input', (e) => {
  e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6);
  if (e.target.value.length === 6) form.requestSubmit();
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = $('#code').value.trim();
  if (!/^[0-9]{6}$/.test(code)) return message('Enter the 6-digit code from your email.');
  const btn = form.querySelector('button[type="submit"]');
  btn.disabled = true;
  btn.textContent = 'Verifying…';
  try {
    await api('/api/auth/verify', { method: 'POST', body: { email, code } });
    location.href = safeNext();
  } catch (err) {
    message(err.message);
    $('#code').value = '';
    $('#code').focus();
    btn.disabled = false;
    btn.textContent = 'Verify & sign in';
  }
});

resendBtn.addEventListener('click', async () => {
  try {
    const res = await api('/api/auth/resend', { method: 'POST', body: { email } });
    message(res.message, 'success');
    cooldown(60);
  } catch (err) {
    message(err.message);
    if (err.body.retryAfter) cooldown(err.body.retryAfter);
  }
});
