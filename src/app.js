const path = require('path');
const express = require('express');
const session = require('express-session');
const MySQLStore = require('express-mysql-session')(session);
const helmet = require('helmet');
const { pool } = require('./db');
const { requireAdminPage } = require('./middleware/auth');

const app = express();
const isProd = process.env.NODE_ENV === 'production';
// Is the site served over HTTPS? (COOKIE_SECURE=false means plain HTTP, e.g. a bare EC2 IP)
const httpsOnly = process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : isProd;

if (isProd) app.set('trust proxy', 1); // behind the nginx reverse proxy

app.use(
  helmet({
    // Only ask browsers to upgrade to HTTPS when the site actually has HTTPS;
    // on plain HTTP this would make every CSS/JS request fail.
    contentSecurityPolicy: { directives: { upgradeInsecureRequests: httpsOnly ? [] : null } },
    strictTransportSecurity: httpsOnly,
  })
);
app.use(express.json({ limit: '20kb' }));

// Server-side sessions stored in MySQL
const store = new MySQLStore({ createDatabaseTable: false, schema: { tableName: 'sessions' } }, pool);
app.use(
  session({
    name: 'cp.sid',
    secret: process.env.SESSION_SECRET || 'dev-only-secret-change-me',
    store,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      // HTTPS-only cookies in production. Set COOKIE_SECURE=false only if the site is served over plain HTTP.
      secure: httpsOnly,
      maxAge: 1000 * 60 * 60 * 8,
    },
  })
);

// Mutating API calls must be JSON (blocks simple cross-site form posts)
app.use('/api', (req, res, next) => {
  if (['POST', 'PUT', 'PATCH'].includes(req.method) && !req.is('application/json')) {
    return res.status(415).json({ error: 'Requests must use Content-Type: application/json.' });
  }
  next();
});

app.use('/api/auth', require('./routes/auth'));
app.use('/api/resources', require('./routes/resources'));
app.use('/api/reports', require('./routes/reports'));
app.use('/api', require('./routes/insights'));

app.use('/api', (req, res) => res.status(404).json({ error: 'Endpoint not found.' }));

// Admin page is protected on the server too
app.get(['/admin', '/admin.html'], requireAdminPage, (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'admin.html'));
});

app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));

app.use((req, res) => res.status(404).sendFile(path.join(__dirname, '..', 'public', '404.html')));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON body.' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
});

module.exports = app;
