# Campus Pulse: remaining work

The foundation is done: database, auth, email verification, status estimation, admin and deployment. This file is the contract for the remaining specs. Build against these endpoints and helpers, add your acceptance checks to `tests/acceptance.js`, and commit from your own GitHub account.

**Deadline: Friday, Dec 4.** Aim to have the APIs working by Wednesday night, so Thursday is free for integration and recording.

## What's already there (use it, don't rebuild it)

| Need | Use |
|---|---|
| DB access | `const { pool } = require('../db')`. Always use parameterized `?` queries. |
| Auth | `requireAuth`, `requireAdmin` from `src/middleware/auth.js`. The current user is `req.session.user` (`{id, name, email, role}`). |
| Categories, valid conditions, features, preferences | `src/lib/catalog.js` (`CATEGORIES`, `PREFERENCES`, `BUILDINGS`, `getCondition(category, code)`, constants) |
| Current status of a resource | `estimate(category, reports)` in `src/lib/estimate.js`. It returns `{status, label, score, level, confidence, activeReports, newestAgeMinutes, breakdown}`. |
| All active resources + their estimates | `resourcesWithEstimates()` in `src/lib/data.js` |
| Report rows with vote totals | `REPORT_SELECT` + `normalizeReport()` in `src/lib/data.js`. It already counts only *eligible* votes (see voting rules). |
| Input validation | `str`, `intId`, `cleanComment` in `src/lib/validate.js` |
| Front-end helpers | `public/js/common.js`: `api()`, `el()` (safe DOM building, never use `innerHTML` with user text), `svgEl()`, `statusBadge()`, `timeAgo()`, `toast()`, `showError()`, `loading()`, `goToLogin()`, `initNav()`, `getMe()`, `getMeta()` |
| Styling | Use the CSS variables in `public/css/style.css` (`--fav/--mix/--unf/--unk`, `--shadow`, fonts…). Existing classes: `.card`, `.btn`, `.badge--*`, `.choice`, `.field`, `.grid-*`, `.empty`, `.alert`. |

Run `npm test`, and with the server running, `npm run test:acceptance`. Both must stay green.

---

## Hussein: directory, details, reporting, voting (specs 3, 4, 5, 8)

### 1. Directory API (spec 3)
Extend `GET /api/resources` in `src/routes/resources.js`:
- `?q=` filters case-insensitively by name.
- `?category=` filters by category. An unknown category returns `400`.
- Keep the existing `?all=1` (admin only).

### 2. Directory page (spec 3): `public/index.html` + `public/js/directory.js`
- Search box (debounced) and category `<select>`. Both are labelled fields.
- Each resource is a card: name, category, building, `statusBadge(estimate)`, and the number and age of active reports. Cards link to `/resource.html?id=…`.
- Loading state, empty state ("No resources match"), and an error with a Retry button.
- Must collapse to one column on a phone.

### 3. Details API (spec 4): `GET /api/resources/:id`
Response:
```json
{
  "resource": { "id": 1, "name": "...", "category": "study_area", "building": "...", "description": "...", "capacity": 220, "features": ["outlets"], "is_active": true },
  "estimate": { "...": "from estimate()" },
  "conditions": [ { "code": "quiet", "label": "Quiet", "score": 1 } ],
  "activeReports": [ /* non-hidden, ≤120 min old, newest first */ ],
  "history":       [ /* all non-hidden reports, newest first, limit 50, each with expired: true/false */ ],
  "cooldownMinutes": 0,
  "viewerHasActiveReport": false
}
```
Each report: `{ id, condition, comment, author, createdAt, ageMinutes, expired, confirms, disputes, myVote, isMine }`.
- Returns `404` for a missing resource, or an inactive one for non-admins.

### 4. Submit an observation (spec 5): `POST /api/resources/:id/reports` (`requireAuth`)
Body `{ condition, comment? }`. The server sets `created_at = UTC_TIMESTAMP()`.
- `400` if the condition isn't valid **for that resource's category** (use `getCondition`). The error should list the allowed codes.
- `400` if the resource is inactive, or the comment isn't a string of ≤280 characters (`cleanComment`).
- `429` if the same user already reported this resource in the last **10 minutes**. Lock the user row (`SELECT … FOR UPDATE` inside a transaction) so two simultaneous submits can't both pass.
- `201 { reportId, estimate }` on success.

### 5. Voting (spec 8): `PUT /api/reports/:id/vote` `{ vote: "confirm" | "dispute" }` and `DELETE /api/reports/:id/vote`
These go in `src/routes/reports.js` (`requireAuth`).

Rules:
- **No voting on your own report** → `403`.
- **No voting if you have an active report on the same resource** → `403`. Someone who reported shouldn't also boost their view through votes. Votes they cast earlier already stop counting automatically through `ELIGIBLE_VOTE`.
- No voting on hidden or expired reports.
- **One vote per user per report.** The table has `UNIQUE(user_id, report_id)`, so use `INSERT … ON DUPLICATE KEY UPDATE`. Switching Confirm to Dispute updates the same row.
- Response: `{ reportId, confirms, disputes, myVote, estimate }`. Count with the same `ELIGIBLE_VOTE` condition.

### 6. Details page (spec 4): `public/resource.html` + `public/js/resource.js`
- Show the resource info, the big estimated status, and the share of each condition.
- Two tabs: "Latest valid" and "Full history". Expired reports are marked "Expired · not counted".
- **Report form:** radio choices built from `conditions`, an optional comment with a character counter, and submit. Visitors who press submit are redirected to sign in (`goToLogin()`). Show server errors (429, 400) in the form.
- **Vote buttons:** show counts and highlight the user's own vote. They're disabled with a reason on your own report, or when `viewerHasActiveReport` is true. After voting, update the counts and the status **without reloading the page**.
- Render comments with `el()` / `textContent` only.

**Your acceptance checks to add:** unauthorized posting (401), invalid condition (400), duplicate report (429), self-vote (403), vote change Confirm→Dispute, reporter can't vote (403), and expired report visible in history but excluded.

---

## Mohammad: UI, dashboard, recommendations, map (specs 1, 6, 9, 11)

### 1. Responsive UI (spec 1)
- Page styles for your pages (and help Hussein with his) in `style.css`, using the existing tokens.
- Check every page at 390 px wide: single-column cards, working hamburger menu, labelled fields, visible focus states.

### 2. Dashboard API (spec 6): `GET /api/dashboard` in `src/routes/insights.js`
Return at least:
- `activeResources`, `activeReports`, `observedResources` (resources with ≥1 active report)
- `favorable[]` and `unfavorable[]`, using `estimate.level`
- `byCategory` (count of favorable/mixed/unfavorable/unknown per category)
- `latest` reports, and report activity over the last 120 minutes

### 3. Dashboard page (spec 6): `public/dashboard.html` + `public/js/dashboard.js`
- Stat tiles, the favorable/unfavorable lists, and **at least one chart**. Draw it yourself with SVG (`svgEl`); no chart libraries.
- Refresh with Fetch on an interval (e.g. 15 s) **without a page reload**. Bonus: listen on a `BroadcastChannel('campus-pulse')` so a report submitted in another tab updates the dashboard instantly. Ask Hussein to `postMessage` after a report or vote.

### 4. Recommendation engine (spec 9): `src/lib/recommend.js` + `GET /api/recommendations?category=&building=&preference=`
- Input: a category, a building or `Any`, and a category-relevant preference from `PREFERENCES[category]`. An invalid preference returns `400`.
- Rank only active resources in that category. Score each one, e.g. out of 100: current condition (`estimate.score`), freshness of the newest report, preference match (current status matches, or the resource has the feature), and preferred building.
- **Unknown status must earn 0 condition points.** It must never count as favorable.
- Every result includes an `explanation: [...]` array showing each component's points.
- Add unit tests in `tests/unit.test.js`. At minimum: Unknown ranks below a known favorable resource, and building + feature bonuses apply.

### 5. Recommendation page (spec 9): `public/recommend.html` + `public/js/recommend.js`
- A form with category choices, a building `<select>` and preference choices that change with the category.
- Results as ranked cards showing the score, the status badge, freshness and the explanation list.

### 6. Creative extension (spec 11): interactive campus map
- An SVG campus with the six `BUILDINGS`. Each building is colored by the average current score of its resources.
- Clicking a building (or pressing Enter/Space on it) filters the directory to that building. Coordinate with Hussein on the directory page: e.g. a `?building=` URL param and an `onSelect` callback.
- Make it keyboard-accessible (`tabindex`, `role="button"`, `aria-pressed`) and include a legend.

**Your acceptance checks to add:** correct recommendations (top result favorable, Unknown scored 0), an invalid preference returns 400, and the dashboard reflects a new report.

---

## Everyone

- **Excel sheet:** fill in who did what as you go (planned vs actual).
- **Report:** every spec labelled with who built it.
- **Video (15–20 min):** each person demos and explains their own specs, including the code. Reseed right before recording: `npm run db:setup`.
- **Deploy:** follow `deploy/AWS.md`.
