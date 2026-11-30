# Warehouse Management System — UI

React + TypeScript single-page app for a 5×5 shuttle warehouse (A1 = transfer point, B1…E5 = 24 storage
locations), backed by a Django REST Framework API.

- **UI repository** (this one): https://github.com/mr-batwings-dev/warehouse-ui
- **API repository**: https://github.com/mr-batwings-dev/warehouse-api — setup details in its [README](https://github.com/mr-batwings-dev/warehouse-api#readme)
- **Hosted UI**: https://warehouse-ui-three.vercel.app (login: https://warehouse-ui-three.vercel.app/login)
- **Hosted API**: https://warehouse-api-weld.vercel.app (health: https://warehouse-api-weld.vercel.app/health/)
- Design and decisions: [DESIGN.md](DESIGN.md) · AI usage: [AI_USAGE.md](AI_USAGE.md)

Demo usernames: `demo_admin`, `demo_auditor`, `demo_technician` (passwords are supplied separately, never in this repo).

## Features

| | Admin | Auditor | Technician |
| --- | :-: | :-: | :-: |
| Warehouse map + pallet details, shuttle status and last transfer | ✓ | ✓ | ✓ |
| Load / unload pallets | ✓ | | ✓ |
| Auditor dashboard: counts, 7-day chart, filterable stock with time-in-stock and CSV export, stock by product, pallet lookup incl. pallets that left, recent movements | ✓ | ✓ | |
| User admin (create, role, reset password, remove/restore access) | ✓ | | |

The map updates within ~3 s of changes made in other sessions (polling), and works on phones and desktops.

## Runtimes

- **Node.js 22 LTS** (Vite 8 requires `^20.19.0 || >=22.12.0`; developed on Node 26). npm ≥ 10.
- **Python 3.12** for the API.
- Playwright 1.65 with **Chromium**.

## Run locally

API (in the API repo; see its README for details):

```bash
python3.12 -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt
export EVAL_ADMIN_PASSWORD=... EVAL_AUDITOR_PASSWORD=... EVAL_TECHNICIAN_PASSWORD=...   # disposable values of your own
python manage.py migrate --noinput
python manage.py seed_demo          # idempotent: demo users, shuttle, 7-day sample history
python manage.py runserver 127.0.0.1:8000 --noreload
```

UI (this repo):

```bash
npm install
VITE_API_BASE_URL=http://127.0.0.1:8000 HOST=127.0.0.1 PORT=5173 npm start
```

Open http://127.0.0.1:5173 and sign in with one of the demo accounts.

### Environment variables (UI)

| Variable | Used for |
| --- | --- |
| `VITE_API_BASE_URL` / `API_BASE_URL` / `REACT_APP_API_BASE_URL` | API base URL baked into the app (first one set wins; default `http://127.0.0.1:8000`) |
| `HOST`, `PORT` | Dev server bind (defaults `localhost`, `5173`) |
| `UI_BASE_URL` / `BASE_URL` | Playwright target (default `http://localhost:5173`) |
| `API_BASE_URL` | Playwright direct API calls for setup/assertions |
| `EVAL_{ADMIN,AUDITOR,TECHNICIAN}_{USERNAME,PASSWORD}` | Credentials the tests log in with — must match what `seed_demo` was run with |
| `PLAYWRIGHT_JSON_OUTPUT_FILE` | JSON report path (default `test-results/results.json`) |

See `.env.example` (placeholders only). Nothing reads `.env` automatically for tests; export the
variables, e.g. `set -a; . ./.env; set +a`.

## Tests

```bash
npx playwright install chromium     # once
npm test                            # = playwright test, Chromium, list + full JSON reporter
```

Both servers must already be running (there is intentionally no `webServer` in `playwright.config.ts`).
The suite runs serially (`workers: 1`) because all tests share one database.

**What is covered** (19 tests, `tests/`):

- *auth-and-roles*: wrong password message; form login → protected route → logout; per-role navigation
  and controls (×3 roles) including guarded deep links; **API-level** 401/403 for auditor writes,
  technician dashboard/user-admin, anonymous access — and that a rejected load changed nothing.
- *stock-operations*: technician loads through the dialog → map cell/summary/details and API state
  agree → cancel then confirm unload → location free, A1 still empty; server validation (duplicate
  pallet in stock shown in the dialog; A1, occupied location and quantity 0 rejected by the API);
  stale unload after another session already unloaded → 409 message (timers frozen to make it
  deterministic); **another session's load and unload appear within 5 s**.
- *dashboard-admin*: dashboard counts equal the live API, 7 history rows, today's value equals the
  live occupancy, every day's occupied + free = 24, stock table length; shuttle page shows DB values; admin creates a user (weak
  password refused first), user logs in, role change takes effect, removing access revokes the
  session and blocks login; phone viewport has no horizontal overflow and the load dialog fits.
- *inspection-and-failures*: load dialog offers exactly the free storage locations (never A1);
  **API outage** (requests aborted) shows an "offline" banner, keeps the last map, and recovers;
  **revoked session** is sent back to login; auditor looks up a pallet that already left stock,
  filters the stock table, and exports CSV (header + row checked); shuttle page shows the latest transfer.

**Data strategy**: tests use the seeded demo accounts, find free locations through the API at run
time, use unique pallet numbers/usernames per run, and unload any pallets they created in `afterEach`.
The suite therefore repeats against the same database without a reset. It logs in once per role and
reuses that token, so it stays well under the API's default login throttle (60/min per IP) even when
run back-to-back. It needs at least two free
storage locations (the seed leaves 11). Users created by the admin test are deactivated, not deleted,
so they accumulate (`e2e_user-*`).

### Recorded results

Fresh SQLite DB → `migrate` → `seed_demo` → both servers → `npm test`, run three times back-to-back
on the same database (macOS, Node 26.5, Python 3.12, Chromium headless shell 159):

```
Running 19 tests using 1 worker
  19 passed (26.2s)
  19 passed (25.7s)
  19 passed (25.8s)
```

JSON stats: `expected: 19, skipped: 0, unexpected: 0, flaky: 0`. API unit tests: `python manage.py test` → 12 passed.

An earlier version of the suite logged in for every test and hit the login throttle (`429`) on a
quick second run when `LOGIN_THROTTLE_RATE` was left at its default; the token reuse above fixed that.
No tests are skipped or known-failing.

## Hosted deployment

All on free tiers, no payment method:

| Part | Provider | Notes |
| --- | --- | --- |
| UI | Vercel (Hobby), static Vite build | `VITE_API_BASE_URL` set at build time; `vercel.json` rewrites routes to `index.html` |
| API | Vercel (Hobby), Python serverless function via Vercel's Django preset | `DJANGO_DEBUG=0`, secret key, `DJANGO_ALLOWED_HOSTS`, `CORS_ALLOWED_ORIGINS` set as Vercel env vars |
| Database | Neon Postgres (free), added through the Vercel Marketplace | `DATABASE_URL` (pooled) injected by the integration |

Migrations and `seed_demo` are run once from a developer machine against Neon's direct
(unpooled) connection string, with the hosted passwords exported as `EVAL_*`; deploys do not migrate
automatically. The hosted passwords exist only in the submission form.

Differences from local: Postgres instead of SQLite (same constraints); serverless cold starts
(first request after idle ≈ 1–3 s) and Neon compute that scales to zero and resumes on the next query;
the login throttle uses per-instance memory, so it is weaker on serverless.

The full Playwright suite was also run against the hosted UI/API (`UI_BASE_URL` / `API_BASE_URL`
pointed at the URLs above): 19 passed in 1.3 min on the final deployment. Each such run leaves one
deactivated `e2e_user-*` account on the hosted database (two exist now).

## Known limitations

- Live updates use polling (3 s map, 5 s dashboard/shuttle), paused while the tab is hidden.
- History is bucketed by UTC day, regardless of the viewer's timezone.
- Pallet details cannot be edited in place; relocation between storage locations is not supported.
- Users are deactivated rather than deleted; test runs leave deactivated `e2e_user-*` accounts.
- Sessions last 12 hours; tokens live in `localStorage`.
- Hosted: serverless cold starts and Neon resume add a few seconds to the first request after idle.
