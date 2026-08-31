# Task — Toggle Ops Panels + Tent Pole Events

## Summary

Two features for the ARC Ops calendar:

1. **Hide operational panels behind a shared toggle.** The team only uses the calendar day-to-day — the Posted Hours / Inbound Hours / ARC Pallets / Completed ARCs panels should be hidden by default and reveal-able via a shared toggle in the top bar.
2. **Tent Pole Events.** New event type ("Tent Pole") for multi-day retail moments (Black Friday, Amazon Prime Day, etc.) with start date, end date, and Amazon cut-off date. Render as a highlighted range on the calendar with a special cut-off day marker.

## Context

- Codebase: Next.js 15 + Supabase port of a single-file prototype.
- Main file: `lib/prototype.ts` (~1200 lines) — prototype HTML/JS preserved verbatim, rendered via `dangerouslySetInnerHTML`.
- Body markup helper: `lib/prototype-body.ts`.
- Data layer: `lib/db.ts` — Supabase client wrapping tables: `events`, `manual_inbound`, `posted_rows`, `arc_pallets`, `completed_arcs`, `app_state`.
- App-wide shared state already lives in `app_state` table — use it for the shared toggle.
- No auth model — anyone with the URL can read/write. Admin/viewer toggle is client-side honor system.
- Data refresh: 10s poll (realtime subscription was disabled per prior commit; keep that behavior).

## Feature 1 — Shared "Show hours tracker" toggle

**Behavior:**
- Add a toggle switch in the top bar of the calendar, near the existing admin/viewer toggle.
- Label: **"Show hours tracker"**.
- Default: **OFF**.
- State is **SHARED across all users** — persist to `app_state` table with key `show_hours_tracker` (boolean).
- When **OFF**: hide the following UI regions entirely:
  - Posted Hours panel (posted metrics, L1/L2/L3 hours displays)
  - Inbound Hours panel (manual inbound rows, add/edit UI)
  - ARC Pallets section
  - Completed ARCs section
  - Any admin controls scoped only to those panels
- When **ON**: everything renders exactly as it does today.
- Toggling updates the UI immediately (no page reload) and syncs to other open browsers within the poll interval (~10s).

**Implementation notes:**
- Read initial value from `app_state` (default `false` if row missing).
- Write via the existing `app_state` update pattern.
- Because `lib/prototype.ts` renders via `dangerouslySetInnerHTML`, follow the same handler pattern the admin/viewer toggle uses (querySelector + click handler + re-render affected regions).

## Feature 2 — Tent Pole Events

**Data model:**
- Add three columns to the `events` table via a new migration file `supabase/02_tent_poles.sql`:
  - `is_tent_pole boolean not null default false`
  - `end_date date` (nullable — only set for tent poles)
  - `cutoff_date date` (nullable — only set for tent poles)
- Migration must be idempotent (`add column if not exists`).
- Update `lib/db.ts` types + read/write functions to carry the new fields.

**Add-event UI:**
- In the existing "add event" dialog, add a new event-type option: **Tent Pole**.
- When selected, reveal three date fields: **Start date**, **End date**, **Cut-off date**. Name (title) uses the existing event title field.
- Validation:
  - `end_date >= start_date` (block save if violated; show inline error).
  - `cutoff_date` should typically be `<= start_date` — if not, show a soft warning but allow save.
- Save writes: `is_tent_pole = true`, `date = start_date`, `end_date`, `cutoff_date`, name.

**Calendar rendering:**
- For every day cell whose date falls between a tent pole's `start_date` and `end_date` inclusive, render a colored highlight **strip across the top of the cell** showing the tent pole name.
- **Color palette:**
  - Base color: one neutral accent that matches the existing design and does NOT collide with existing event-type colors already in `lib/prototype.ts` / project CSS. Inspect the current palette and pick accordingly.
  - When MULTIPLE tent poles overlap on the same day, **stack the strips vertically** and assign each a different color from a small palette (4–5 accent colors) that all fit the existing design.
- On the **cut-off day** for a tent pole, render an additional badge in that day cell reading: **"Cutoff — X days out"** where X = days between the cutoff date and the tent pole's `start_date` (dynamic).
  - Example: cutoff `2026-11-20`, start `2026-11-28` → "Cutoff — 8 days out".
  - If cutoff is on the start date → "Cutoff — Day of".
  - If cutoff is after start_date → "Cutoff — Past".
- Both strip and cutoff badge are clickable → open the tent pole detail card.

**Detail card:**
- Reuse the existing event detail card pattern.
- Additional fields for tent poles: End date, Cut-off date, and a status line — one of:
  - "Starts in N days" (before start)
  - "In progress: day X of Y" (currently between start and end)
  - "Ended N days ago" (after end)

**Editing / deleting:**
- Admin can edit tent pole events (name + all three dates) via the same edit flow.
- Admin can delete tent pole events.

## Files that likely change

- `supabase/02_tent_poles.sql` (new migration)
- `lib/db.ts` (types + queries + app_state getter/setter for `show_hours_tracker`)
- `lib/prototype.ts` (toggle handler, add-event dialog, calendar rendering, detail card)
- `lib/prototype-body.ts` (top-bar toggle markup)
- Whatever CSS holds the day-cell styles (add strip + cutoff badge classes)
- New tests in `tests/`:
  - `app_state.show_hours_tracker` round-trip
  - Tent pole creation writes correct rows
  - Day-cell coverage logic (given start/end, correct set of days are covered)
  - Cutoff day-count math (all three branches: before, day-of, past)

## Acceptance criteria

- Fresh page load with default state shows calendar only (hours tracker hidden).
- Flipping the toggle reveals the ops panels; refresh persists; another browser reflects the change within ~10s.
- Admin can create a tent pole with name + start + end + cutoff. It appears on all days in range with a colored strip.
- Cut-off day cell shows the correct dynamic day count.
- Two overlapping tent poles show stacked, in different colors.
- Admin can delete a tent pole; it disappears from all covered day cells immediately.
- No regressions: existing events, admin/viewer toggle, and (when hours tracker is ON) all Posted/Inbound Hours flows still work exactly as before.
- `npm run build` passes.
- `npx vitest run` — all tests pass (existing + new).

## Deploy

- Commit each logical unit as its own commit with a clear message (e.g. "feat: shared show-hours-tracker toggle", "feat: tent pole events schema", "feat: tent pole rendering on calendar").
- Push to `main`. Vercel will redeploy automatically.
- In the final commit message (or a `docs/DEPLOY_NOTES.md` file), include:
  - The path to the SQL migration file so Jared can run it manually in the Supabase SQL editor. **Do NOT run the migration automatically.**
  - A short "what to click / test" summary for the live site once Vercel redeploys.

## Guardrails

- Do NOT touch `.env.local` or any real secrets.
- Do NOT run destructive database operations.
- Do NOT force-push to `main`.
- Preserve the existing prototype code style (raw DOM manipulation via querySelector/innerHTML). Do NOT refactor into React state unless strictly required for a specific new piece.
- If you hit a genuine product ambiguity (color choice, exact wording, edge case), pick the sensible default, note the choice in the commit message / PR body, and continue. Do NOT block on it.
