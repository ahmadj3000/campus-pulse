# Campus Pulse

A crowdsourced campus resource platform (CMPS 278). Students report the live condition of study areas, computer labs, printers and cafeterias. The app estimates each resource's current status from recent, community-validated reports and recommends the best match.

> **Status:** all specs are implemented: auth with AUB email verification, directory, details, reporting, voting, status estimation, dashboard, recommendations, campus map, admin and AWS deployment.

**Team:** Ahmad Jaber · Hussein Ghaddaf · Mohammad Hossari

**Stack:** HTML5, CSS3, vanilla JavaScript (DOM + Fetch, ES modules) · Node.js + Express (REST JSON API) · MySQL. No React/Vue/Angular/Bootstrap and no chart libraries (charts are hand-drawn SVG).

## Quick start (local)

Requirements: Node.js 18+, MySQL 8 (or MariaDB 10.6+).

```bash
npm install
cp .env.example .env          # set DB_USER / DB_PASSWORD / SESSION_SECRET
npm run db:setup              # creates the database, applies db/schema.sql and db/seed.sql
npm start                     # http://localhost:3000
```

> Seeded report times are relative to when the seed runs. Re-run `npm run db:setup` right before a demo so the freshness examples (5 min vs 80 min, 121 min expired) line up.

### Demo accounts

| Role  | Email                     | Password      |
|-------|---------------------------|---------------|
| Admin | admin@campuspulse.test    | Admin123!     |
| User  | sara@campuspulse.test     | Student123!   |
| User  | omar@ / lina@ / karim@campuspulse.test | Student123! |

New sign-ups must use an AUB student email (3 letters + 2 digits, e.g. `abc12@mail.aub.edu`). The seeded demo accounts can still sign in.

### Tests

```bash
npm test                    # unit tests: estimation + recommendation algorithms, validation
npm run test:acceptance     # acceptance checks against a running, freshly seeded server
BASE_URL=https://your-app.example npm run test:acceptance   # against the deployed site
```

## Deployment (AWS)

The app runs on one EC2 instance (nginx → Node → MySQL). Sign-up verification emails go **SQS → Lambda → SES**. The full step-by-step guide is [`deploy/AWS.md`](deploy/AWS.md), and [`deploy/setup-ec2.sh`](deploy/setup-ec2.sh) sets up the whole server in one command.

## Sign-up verification

1. A student registers with an AUB email (`abc12@mail.aub.edu`).
2. The account is created **unverified**, and a 6-digit code is generated. Only its SHA-256 hash is stored. It expires after 10 minutes and allows 5 attempts.
3. The API queues `{type: "verify-email", to, name, code}` on SQS and returns immediately.
4. The Lambda worker (`lambda/email-worker/index.mjs`) sends it with SES. Failed sends are retried, then moved to a dead-letter queue.
5. The student enters the code on `/verify.html`, which verifies the account and signs them in. Unverified accounts can't sign in. Resend has a 60-second cooldown.

Locally (no `SQS_QUEUE_URL`), the code is printed in the server terminal as `[email:dev] Verification code for …`.

## Project structure

```
server.js                 entry point
src/app.js                Express app: security headers, sessions, routes, error handling
src/db.js                 MySQL connection pool
src/middleware/auth.js    requireAuth / requireAdmin (server-side role enforcement)
src/lib/catalog.js        categories, valid conditions, features, preferences, constants
src/lib/estimate.js       freshness- and vote-weighted status estimation
src/lib/data.js           shared SQL queries (estimates, eligible-vote counting)
src/lib/recommend.js      recommendation scoring + explanations
src/lib/verification.js   sign-up codes (issue, hash, check, cooldown)
src/lib/mailer.js         queues emails on SQS (console fallback locally)
lambda/email-worker/      SQS-triggered Lambda that sends email via SES
deploy/                   EC2 setup/update scripts, IAM policies, AWS guide
src/routes/               auth, resources (directory, details, reporting, admin CRUD), reports (voting + moderation), insights (meta, dashboard, recommendations)
db/schema.sql, seed.sql   relational schema + seed data; db/setup.js applies both
public/                   HTML pages, css/style.css, js/ (common.js helpers, auth, verify, admin, directory, resource, dashboard, recommend, map)
tests/                    unit tests + acceptance script (all spec 14 cases)
```

## Features by spec

| # | Spec | Owner | Status |
|---|------|-------|--------|
| 1 | Responsive site, accessible nav, loading states, clear errors | Ahmad | ✅ |
| 2 | Sign up / in / out (AUB emails only, verified via SQS → Lambda → SES), bcrypt, MySQL sessions, roles | Ahmad | ✅ |
| 3 | Resource directory, search + category filter, building filter from the map | Mohammad | ✅ |
| 4 | Resource details: info, estimated status, latest valid reports, history, reporting form | Mohammad | ✅ |
| 5 | Crowdsourced observations: category-specific conditions, invalid-condition and 10-minute duplicate rejection | Mohammad | ✅ |
| 6 | Dashboard: counts, favorable/unfavorable, 2 SVG charts, live Fetch updates | Hussein | ✅ |
| 7 | Freshness, expiry, Unknown status | Ahmad | ✅ `src/lib/estimate.js` |
| 8 | Community validation: confirm/dispute, one changeable vote, no self-votes, reporters can't vote on the same resource | Mohammad | ✅ |
| 9 | Recommendation engine: ranked, explained, Unknown never favorable | Hussein | ✅ `src/lib/recommend.js` |
| 10 | Admin: add/edit/deactivate resources, moderate reports, server-enforced roles | Ahmad | ✅ |
| 11 | Creative extension: interactive campus map (home page, sets `?building=`) | Hussein | ✅ `public/js/map.js` |
| 12 | Express + MySQL, validation, secure sessions, safe rendering | Ahmad | ✅ |
| 13 | Relational schema + seed scripts | Ahmad | ✅ |
| 14 | Acceptance cases | Ahmad, Mohammad | ✅ `tests/acceptance.js` |
| – | AWS deployment (EC2, nginx, HTTPS) + email verification (SQS → Lambda → SES) | Ahmad | ✅ `deploy/`, `lambda/` |

## Design

"Riso print" look: paper stock with a halftone dot texture, fluorescent pink and riso blue inks, hard ink borders and offset "misregistered" shadows. Every color and font is a CSS custom property on `:root` in `public/css/style.css`. Status colors, the campus map and the SVG charts all read those variables. Fonts (Archivo Black, Space Grotesk, Space Mono, OFL) are self-hosted in `public/fonts`, so the site makes no external requests.

## Algorithms

**Status estimation (spec 7 + 8).** Only non-hidden reports from the last 120 minutes count. Each report's weight is

```
weight = 0.5 ^ (age_minutes / 30)  ×  (1 + confirms) / (1 + disputes)
```

so a report loses half its influence every 30 minutes, and confirmations and disputes scale it up or down. A vote only counts if the voter has no active report on the same resource. This stops someone from reporting and then boosting their own view by confirming agreeing reports or disputing conflicting ones. The server also rejects new votes from such users (403). The displayed status is the condition with the largest total weight. The score (0 to 1) is the weighted average of condition scores: favorable = 1, middle = 0.5, unfavorable = 0. With no active reports the status is **Unknown**. Example: a 5-min "Quiet" report (weight 0.89) easily outweighs an 80-min "Crowded" report (weight 0.16).

**Recommendations (spec 9).** Each compatible resource gets a score out of 100:

| Component | Points |
|---|---|
| Current condition | score × 50. Unknown earns 0 |
| Freshness of newest report | up to 15, falling linearly to 0 at 120 min |
| Preference match (the desired condition is current, or the resource has the feature) | 25 |
| In the preferred building | 10 |

Every result lists the points it earned for each component.

## Security

- Sign-up requires proving ownership of the AUB inbox. Codes are random (`crypto.randomInt`), stored only as hashes, compared in constant time, expire after 10 minutes and are limited to 5 attempts.
- Passwords hashed with bcrypt (cost 12). Login uses a generic "Invalid email or password" message and is rate-limited.
- Server-side sessions are stored in MySQL. Cookies are `httpOnly`, `sameSite=lax`, and `secure` in production (override with `COOKIE_SECURE=false` only for plain-HTTP hosting). The session id is regenerated on login.
- Every protected endpoint checks the role on the server (401 not signed in, 403 not an admin).
- AWS access uses an EC2 instance role with only `sqs:SendMessage` on one queue. There are no AWS keys in `.env`.
- All SQL uses parameterized queries. Inputs are validated on the server (lengths, enums, category-specific conditions and features).
- Comments are stored as plain text and rendered with `textContent` only, so HTML is never interpreted. Helmet sets a strict Content Security Policy (no inline scripts).
- Mutating API calls must be JSON, which blocks cross-site form posts. The `next` redirect only allows same-site paths.

## API reference

| Method | Path | Auth | Status |
|---|---|---|---|
| POST | `/api/auth/register`, `/api/auth/verify` `{email, code}`, `/api/auth/resend`, `/api/auth/login`, `/api/auth/logout` | – | ✅ |
| GET | `/api/auth/me`, `/api/meta` | – | ✅ |
| GET | `/api/resources?q=&category=&building=` (admins: `&all=1` includes inactive) | – | ✅ |
| POST / PUT | `/api/resources`, `/api/resources/:id` | admin | ✅ |
| PATCH | `/api/resources/:id/active` `{is_active}` | admin | ✅ |
| GET / PATCH / DELETE | `/api/reports`, `/api/reports/:id` `{hidden}` | admin | ✅ |
| GET | `/api/resources/:id` | – | ✅ |
| POST | `/api/resources/:id/reports` | user | ✅ |
| PUT / DELETE | `/api/reports/:id/vote` | user | ✅ |
| GET | `/api/dashboard`, `/api/recommendations?category=&building=&preference=` | – | ✅ |
