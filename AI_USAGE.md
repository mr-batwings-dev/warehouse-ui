# AI usage

## Tools

- **Claude Code** (Anthropic, Claude Opus 5.5 model) in the Claude desktop app, with shell access and
  a built-in browser pane. Used for nearly all code, tests and documentation in both repositories.
- No other AI tools.

## What it was used for

1. **Reading the brief and planning**: I gave the agent the assignment text. It proposed the data
   model (pallet rows as the movement log, partial unique indexes, no Location table), the role matrix,
   endpoint list, history definition, and the test strategy, then implemented them.
2. **Implementation**: Django project/app, models, serializers, views, token auth, `seed_demo`;
   the React app (pages, polling hook, CSS, SVG chart); Playwright config, helpers and specs.
3. **Documentation**: first drafts of README, DESIGN.md, this file and the API README.

## How the output was checked

- **API unit tests** (`python manage.py test`, 8 tests): role matrix, validation and normalization,
  unload conflict, history consistency with live state, user lifecycle and self-demotion guard.
- **Fresh-database run exactly as the evaluator would**: new SQLite file → `migrate --noinput` →
  `seed_demo` (run twice to confirm idempotency: no duplicate users or history) → `runserver
  --noreload` + `npm start` with `HOST`/`PORT` → `npm test`. 14/14 passed, then passed again on the
  same database to check repeatability. JSON report stats inspected.
- **Manual browser checks** in the agent's browser pane: technician map, admin dashboard chart,
  375 px mobile map.
- `tsc -b` strict type-check and a production `vite build`.

## Concrete corrections made during the work

- `npm install` failed on a peer conflict (Vite 7 vs the latest React plugin) → moved to Vite 8 and
  documented its Node requirement (`^20.19 || >=22.12`) in `engines`.
- DRF's built-in `Token` is one per user, so logging out in one browser would log out every session
  (and break the two-session test) → replaced with a small per-session `AuthToken` model with 12 h expiry.
- A first throttle class re-implemented DRF internals → replaced with a 2-line `AnonRateThrottle` subclass.
- `UNAUTHENTICATED_USER = None` was set, which would crash the anonymous login throttle → removed.
- Map cells were marked up with ARIA `grid`/`gridcell` roles in an invalid structure → removed; each
  cell is a labelled button instead.
- On phones the cell's "Free/Occupied" word was hidden by CSS, leaving colour as the main cue (the brief
  forbids colour-only) → a □/■ glyph now always shows; only the word is hidden.
- The stale-unload test could race with background polling → it now freezes page timers with
  `page.clock.install()` and asserts the exact 409 message.
- Seed initially produced 19/24 occupied, leaving few free spots for tests → tuned the unload ratio
  (now 13/24 occupied).
- Hosting on Vercel: Django rejected requests because Vercel sends the per-deployment hostname as
  `Host` → `VERCEL_URL` is now appended to `ALLOWED_HOSTS`. A hand-written `api/index.py` + rewrite
  made Django see every path as `/api/index` (404) → removed in favour of Vercel's Django preset.
- Second improvement pass (pallet lookup, CSV export, live indicator, failure-path tests): running the
  suite back-to-back returned `429` on login because every test logged in and the local server used the
  default 60/min throttle → tests now reuse one token per role (a fresh one only where a test revokes it).
- Hosted verification: the same Playwright suite was pointed at the hosted URLs and passed 14/14.

## Remaining uncertainty

- The hosted deployment depends on free tiers (Vercel Hobby, Neon free); limits or policy changes could affect availability.
- Behaviour was verified on macOS with Node 26 and Python 3.12; the evaluator's Node 22 / Linux
  environment was not tested directly.
- Concurrency safety relies on DB unique indexes; it was reasoned about and unit-tested for the
  sequential case, not load-tested with truly simultaneous requests.
