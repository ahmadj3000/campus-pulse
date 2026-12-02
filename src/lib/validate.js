// Small server-side validation helpers.

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
// Only AUB student accounts may register: 3 letters + 2 digits, e.g. abc12@mail.aub.edu
const AUB_STUDENT_EMAIL_RE = /^[a-z]{3}[0-9]{2}@mail\.aub\.edu$/;

function str(v, { max = 255, min = 0 } = {}) {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (s.length < min || s.length > max) return null;
  return s;
}

function intId(v) {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function isEmail(v) {
  return typeof v === 'string' && v.length <= 160 && EMAIL_RE.test(v);
}

// Remove control characters; comments are always rendered with textContent on the client.
function isAubStudentEmail(v) {
  return typeof v === 'string' && AUB_STUDENT_EMAIL_RE.test(v.trim().toLowerCase());
}

function cleanComment(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string') return undefined; // invalid
  // eslint-disable-next-line no-control-regex
  const s = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  if (s.length > 280) return undefined;
  return s || null;
}

module.exports = { str, intId, isEmail, isAubStudentEmail, cleanComment, AUB_STUDENT_EMAIL_RE };
