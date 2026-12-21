# TASK: New "3PL Inbound" calendar tab

You're on the `feature/tpl-inbound` branch, based on main bec134f. When done: commit (include docs/3PL_INBOUND_SPEC.md), push, and open a PR with `gh pr create`. Do NOT merge. Do NOT push to main.

**The full approved spec is in `docs/3PL_INBOUND_SPEC.md` (now v1.2 — includes new §9). Read it first; it wins over this file wherever they differ.**

## Build
1. **Migration `supabase/12_tpl_inbound.sql`** (runs automatically via db-migrate.yml on merge; never touch Supabase by hand).
   - Make it idempotent, with `create table if not exists`, matching the style of migrations 08–11 and the existing RLS/grant pattern for app tables. Check what the anon key can do on the existing tables and mirror it.
   - Add a `tpl_locations` table (code PK, name, color), seeded with the 6 locations from spec §3 using `on conflict do nothing`.
   - Add a `tpl_inbound` table with the fields from spec §5:
     - po (unique), supplier, location_code, arrival_date, type ('tentative'|'confirmed', default tentative), cases, pallets, weight_lb, line_count, note, private_note, received bool, received_date, pickup_ref, pallet_dims, updated_by, updated_at.
     - Sheet "last seen" columns for the app-edit hold. Mirror exactly how Line Hours does its sync hold: look at how lh items store sheet vs app values in lib/db.ts, lib/linehours.ts and the earlier migrations, and use the same pattern.
2. **Pure logic in `lib/tplinbound.ts`** (no DOM, fully unit-tested):
   - `isInScope` and `resolveLocation` (spec §6 rule order: Haul warehouse_code → private note → PO Dest). POs 941–946 have a blank PO Dest but are AB.
   - A private-note parser: "Ft. Worth, TX" → ABFTWORTH, "SHIP TO TQL" → TQL, and the same for Ontario, Bath, Edgerton and Gaston.
   - A feed-merge function that applies the hold rule. The feed ALWAYS creates or keeps Tentative and never sets or clears Confirmed. App edits to date, type and location hold until the sheet value changes.
   - Main's sync script (outside this repo) is the feed writer. Document the table contract it must write to in `docs/TPL_INBOUND_FEED.md`.
3. **UI:** a new tab "3PL Inbound" next to Line Hours, in lib/prototype.ts and app/globals.css.
   - Do not change the other tabs.
   - Month/week calendar.
   - Events use their location color:
     - tentative: outlined or light fill, ▽
     - confirmed: solid fill, ▼
     - received: dimmed with ✓
   - Unknown location: grey, plus "unassigned color".
   - The legend is editable (name + color) and saves only that row.
   - The click popup shows all fields plus the private note. It can edit date, type, note and location override.
   - A one-click "Mark Confirmed" / "Mark Tentative" toggle in the popup. Pickup ref, pallets, weight (lb) and pallet dims are optional plain fields filled by hand. **No paste box, no email parser** (removed in v1.2).
   - If the table is missing or empty, show an empty state, not an error.
4. **Data layer** in lib/db.ts:
   - Do targeted writes only: `.update({changed fields}).eq(...)`. Never upsert whole rows for partial edits.
   - **Zero writes on page load.**

## v1.2 changes (Jared 12/21) — spec §9 wins
- Locations: `tpl_locations` also gets `badge` (TQL/ONT/FTW/EDG/GSN/BTH), editable `address` (initially blank), and a sort order. Haul po_number is zero-padded ("000946") — strip leading zeros when mapping.
- Legend: TQL alone, then an "AB" group header with the 5 sites west→east (ONT, FTW, EDG, GSN, BTH). Clicking a legend item toggles that location on/off (view filter only, no write).
- Day cells: fixed stacking order TQL, ONT, FTW, EDG, GSN, BTH, so each site is always in the same slot; 12/29's 6 AB POs read as aligned rows.
- Chip text "[badge] PO# · supplier short · truck x/y", e.g. "ONT 946 · Tuffy's · 1/2". Badge always shown. Same site same day (945+946) = two chips, never merged.
- Week view: one horizontal lane per location, days as columns.
- Tests: add badge/order, legend toggle, stacking order, chip text format, and 945+946 as two chips.

## Previous run
A previous run of this task was stopped part-way. The working tree may hold its partial, uncommitted work. Review it, keep what's good, remove anything for the paste box/parser, and finish.

## Boundaries
- Desktop only. No secrets or .env in commits. Don't touch other tabs' behaviour, scheduling math, or existing migrations.

## Verify
- Run `pnpm test`; it's currently ~294 and all of those must still pass. Add tests for:
  - feed mapping (all 14 POs in spec §7, including 941–946 resolved to the correct AB sites)
  - legend colors, plus the unassigned grey
  - tentative / confirmed / received render
  - the app-edit hold, and the feed never touching Confirmed
  - the exact write payload keys for each edit
- Run `pnpm build`.
- Run a Playwright check in Chrome (channel 'chrome') on local dev with stubbed data, all writes intercepted:
  - Open the tab, then check the legend and events.
  - Toggle Mark Confirmed, fill ref/pallets by hand; check the payload keys.
  - Mark Tentative.
  - Edit a legend color.
  - Assert 0 writes on load.
  - Save screenshots to `docs/screenshots/tpl-inbound/`.
- Put a short summary, the test count and the screenshots list in the PR body.
