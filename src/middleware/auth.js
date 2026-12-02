// Role enforcement happens on the server for every protected endpoint.

function requireAuth(req, res, next) {
  if (!req.session || !req.session.user) {
    return res.status(401).json({ error: 'You must be signed in to do that.' });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.session || !req.session.user) {
    return res.status(401).json({ error: 'You must be signed in to do that.' });
  }
  if (req.session.user.role !== 'admin') {
    return res.status(403).json({ error: 'Administrator access required.' });
  }
  next();
}

// For HTML pages: redirect instead of returning JSON
function requireAdminPage(req, res, next) {
  const user = req.session && req.session.user;
  if (!user) return res.redirect('/login.html?next=' + encodeURIComponent(req.originalUrl));
  if (user.role !== 'admin') return res.status(403).sendFile('403.html', { root: 'public' });
  next();
}

module.exports = { requireAuth, requireAdmin, requireAdminPage };
