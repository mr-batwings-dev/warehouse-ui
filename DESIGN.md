# Design

## 1. Interpretation of the brief

A small, real (not mocked) warehouse system: a 5×5 floor, one transfer point (A1), 24 single-pallet
storage locations, one shuttle, three roles. Operations are instantaneous: a **load** means
"palletize at A1 and the shuttle moves it to the chosen location" in one atomic step; an **unload**
means "the shuttle brings the pallet back to A1 and it leaves stock". A1 never holds stock, so there
is no "clear the tray" step.

Scope I kept deliberately small: no hardware simulation, no movement animation, no shuttle
queue/scheduling, no stock adjustments beyond load/unload.

## 2. Architecture

```
React + TypeScript (Vite SPA) ── fetch, Authorization: Token ──▶ Django + DRF ──▶ SQLite (local) / PostgreSQL (hosted)
     polls every 3–5 s while the tab is visible
```

- **UI** (`warehouse-ui`): React 19, react-router, plain CSS (no component library — the screens are
  simple and native `<dialog>`, `<meter>`, `<select>` cover the needs). The chart is a small hand-written SVG.
  One file per page in `src/pages`; shared bits (auth context, role helpers, polling hook) in `src/App.tsx`;
  the API client and types in `src/api.ts`.
- **API** (`warehouse-api`): one Django app `warehouse` — `models.py`, `serializers.py` (validation),
  `views.py` (function views), `auth.py` (token auth + role permissions), `management/commands/seed_demo.py`.

### Data model

| Model | Key fields | Notes |
| --- | --- | --- |
| `User` (custom `AbstractUser`) | `role` ∈ admin/auditor/technician, `is_active` | "Remove access" = `is_active=False`, keeps audit references intact |
| `AuthToken` | `key`, `user`, `created` | One token **per login session**, 12 h lifetime. DRF's built-in Token is one-per-user, so logging out one browser would log out all of them |
| `Pallet` | `pallet_number`, `barcode`, `product`, `quantity`, `location`, `loaded_at/by`, `unloaded_at/by` | A row per pallet visit. Never deleted; `unloaded_at IS NULL` means "in stock". Doubles as the movement log |
| `Shuttle` | `identifier`, `status`, `battery_percent` | Read-only in the app; seeded |

Locations are **not** a table: the 25 codes are fixed constants (`ALL_LOCATIONS`, `STORAGE_LOCATIONS`).
A location is occupied iff an in-stock pallet references it.

Database constraints (enforced on both SQLite and Postgres):

- partial unique index on `location` where `unloaded_at IS NULL` → **one pallet per location**, even under concurrent requests;
- partial unique indexes on `pallet_number` and `barcode` among in-stock pallets → no duplicate pallet identity in stock
  (a pallet number may be reused after the pallet has left);
- check constraint: `location <> 'A1'`; `battery_percent <= 100`.

## 3. Permissions

| Feature | Admin | Auditor | Technician |
| --- | :-: | :-: | :-: |
| Map, pallet details, shuttle | ✓ | ✓ | ✓ |
| Load / unload | ✓ | – | ✓ |
| Auditor dashboard | ✓ | ✓ | – |
| User administration | ✓ | – | – |

Enforced in the API by DRF permission classes (`auth.py`) on every endpoint; the UI uses the same table
(`can.*` in `App.tsx`) only to hide controls and guard routes. Role changes take effect on the very next
request because the role is read from the DB per request. Removing access or resetting a password
revokes that user's existing tokens immediately.

Admin safeguards: an admin cannot demote or deactivate **themselves** (prevents locking the system out
of administration). Admins may set other users to any role, including admin.

## 4. Workflows and validation

**Load** (`POST /api/pallets/`)
- pallet number and barcode: trimmed, upper-cased, letters/digits/hyphen only; pallet number ≤ 32 chars,
  barcode 4–64 chars; both must not already be in stock.
- product: whitespace-collapsed, 1–120 chars. quantity: integer 1–100 000.
- destination: must be one of B1…E5 (A1 and off-grid codes rejected with specific messages) and free.
- The UI mirrors the cheap checks (`required`, `min`, `pattern`) and only offers free locations, but the
  server is authoritative. Field errors are shown next to each field; the dialog stays open with input kept.
- Race: two users loading the same spot both pass validation → the DB unique index lets one insert
  succeed; the other gets **409** "taken by another operation, refresh".

**Unload** (`POST /api/pallets/<id>/unload/`)
- Keyed by **pallet id, not location**, so a stale screen cannot unload a different pallet that was
  placed in the same spot meanwhile.
- A single conditional `UPDATE … WHERE unloaded_at IS NULL` makes it atomic; a second unload returns **409**.
- UI requires an explicit confirm step (it removes stock).

**Live updates**: the map polls `/api/warehouse/` every 3 s (dashboard/shuttle 5 s) while the tab is
visible, refetches immediately when the tab becomes visible, and immediately after the user's own
operations. Out-of-order responses are discarded. Worst-case staleness ≈ 3 s + request time (< 5 s target).

**Inspection (auditor/admin)**: besides the chart, the dashboard has a stock table with a client-side
filter, time in stock, and CSV export (cells quoted, leading `= + - @` prefixed with `'` to prevent
spreadsheet formula injection); stock by product; recent movements; and a server-side **pallet lookup**
(`/api/pallets/search/`) that also finds pallets that have left, showing where they were, who moved them
and how long they stayed. The shuttle page shows the last transfer, derived from pallet timestamps
(one shuttle, so every movement was its movement) instead of a separate field that could drift.

**Failure handling**: network failure → "Cannot reach the server"; polling failures show a non-blocking
banner, keep the last data, and flip the map's "● Live" indicator to "● Offline" until the next
successful poll; 401 anywhere → token cleared, back to login; 403 shows the server message.

**Auth**: username/password → random 160-bit token stored in `localStorage`, sent as `Authorization: Token`.
No cookies, so no CSRF surface; the trade-off is that XSS could read the token (React escapes output and
there is no `dangerouslySetInnerHTML`). Login is throttled per IP (`LOGIN_THROTTLE_RATE`, default 60/min).
Passwords: Django validators (min 12, not common, not all-numeric) plus no whitespace.

## 5. Historical chart — what a daily value means

- The chart shows the **last 7 UTC calendar days including today**.
- For each past day, the value is the **number of occupied storage locations at the end of that day
  (00:00 UTC of the next day)**; free = 24 − occupied. For **today** it is the value **right now**.
- It is computed on request from pallet timestamps:
  `occupied(t) = count(pallets where loaded_at ≤ t and (unloaded_at is null or unloaded_at > t))`.
  No separate snapshot table exists, so history can never drift from the current state: today's bar
  always equals the live map and the summary cards (a Playwright test asserts this).
- **Sample data**: on an empty database `seed_demo` starts from 9 pallets loaded 8 days earlier, then
  replays a deterministic sequence (fixed RNG seed 2026) of loads/unloads every 3–9 hours across the
  7 days before the seed ran (≈ 25 pallets in total, 13 left in stock). Those rows *are* the
  current stock, so the history and the map are one consistent story. The absolute dates are relative
  to when the seed ran; as days pass, older seeded activity scrolls out of the window and real
  operations fill it.
- Brief spikes inside a day (load then unload before midnight) are not visible in an end-of-day value;
  the dashboard's "loads / unloads (7 d)" and the recent-movements table cover that.

## 6. Trade-offs

- **Polling over WebSockets**: allowed by the brief, trivial to host on free tiers, ~1 small request per
  3 s per open tab. Upgrade path: SSE/Channels if the floor or user count grows.
- **History computed, not stored**: 7 `COUNT` queries per dashboard load. Fine for thousands of
  pallets (indexed timestamps); for large history, add a nightly snapshot table.
- **No Location table**: the grid is fixed by the brief. If layouts became configurable, a `Location`
  model with an FK from `Pallet` would replace the constants.
- **Pallet row = movement log**: simple and sufficient because a pallet visit has exactly one load and
  at most one unload. Richer events (relocations, adjustments) would need a separate event table.
- **Tokens in localStorage** instead of HttpOnly cookies: simpler cross-origin setup (UI and API on
  different hosts); see XSS note above.
- **No UI component library**: fewer dependencies; the cost is hand-written CSS.
- **Login throttle in process memory**: works for one local process; on serverless hosting each
  instance has its own counter, so it is a weaker brake there. A shared cache (DB/Redis) would fix it.

## 7. Deferred / not done

- Editing a pallet in place (fix a typo) — currently unload + reload.
- Relocating a pallet between storage locations.
- Shuttle status changes tied to operations, or a busy/fault state blocking operations.
- Hard-deleting users (deactivation is used to keep audit history).
- Self-service password change; password-reset emails.
- Pagination of the dashboard tables (24 locations max, 30 recent movements).
- Timezone selection for history buckets (fixed to UTC).
