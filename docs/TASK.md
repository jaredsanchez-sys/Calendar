# TASK: 3PL Inbound v1.3 — manual Received, drag to reschedule, cleaner chips

You're on `feature/tpl-v13`, cut from main 13d9de5. When done: commit (include docs/3PL_INBOUND_SPEC.md), push, open a PR with `gh pr create`. Do NOT merge. Do NOT push to main.

**Spec: `docs/3PL_INBOUND_SPEC.md` §10 (v1.3). Read it first; it wins wherever this file differs.** Existing code: lib/tplinbound.ts, lib/db.ts (tpl functions), lib/prototype.ts + lib/prototype-body.ts (3PL tab), app/globals.css (.tpl-*), supabase/12_tpl_inbound.sql, docs/TPL_INBOUND_FEED.md.

## Build
1. **Migration `supabase/14_tpl_received_manual.sql`** (idempotent, style of 12/13):
   - `alter table tpl_inbound add column if not exists received_manual boolean` (nullable, no default)
   - `alter table tpl_inbound add column if not exists received_manual_at timestamptz`
   - `notify pgrst, 'reload schema'`. Touch nothing else.
2. **Logic (lib/tplinbound.ts):**
   - `displayReceived(item) = item.receivedManual ?? item.received`.
   - The status is 'received' if displayReceived, else the type.
   - `chipText` becomes "[badge] PO# · supplier" with no truck suffix. Keep `noteTruck` for the popup.
   - The feed merge must never touch `received_manual`. Update docs/TPL_INBOUND_FEED.md to say so; the contract is otherwise unchanged.
3. **Data layer (lib/db.ts), targeted writes only, `.update({...}).eq('po', po)`:**
   - Received: `{received_manual: true, received_manual_at, updated_by, updated_at}`.
   - Moving off Received: `{received_manual: false, received_manual_at, updated_by, updated_at}`, plus `type` only when it changes.
   - Drag: `{arrival_date, updated_by, updated_at}` only.
   - Load `received_manual` and `received_manual_at`. If the columns are missing (migration not yet run), treat them as null without erroring.
4. **UI:**
   - The popup gets a 3-button status control: Tentative / Confirmed / Received. It replaces the Mark Confirmed/Tentative toggle; keep the manual ref/pallets/weight/dims fields. The popup also shows the truck text from the note.
   - Drag chips (HTML5 drag events) in month and week view.
     - A drop on a different day writes only the date. In week view, a different lane changes the date only, never the location.
     - A same-day drop makes 0 writes.
     - After a move, show a toast "Moved PO 945 to Tue 12/30 · Undo". Undo writes the old date back, again `{arrival_date}` only.
   - Chip styles per §10d:
     - Tentative: dashed location-color border, transparent, muted italic, "TENT".
     - Confirmed: solid location color, bold white, ▼, "CONF".
     - Received: grey, strikethrough, ✓.
   - Add a status key (the 3 styles) to the legend.
   - Clicking a chip still opens the popup. Dragging must not also open it.
   - **Zero writes on load.**

## Verify
- `pnpm test` must pass (currently 380). Add tests for:
  - the coalesce logic (null/true/false manual over each feed value)
  - status-control payloads, asserting exact keys
  - drag payload exact keys `{arrival_date, updated_by, updated_at}`, plus a same-day drop making 0 writes
  - Undo payload
  - new chip text (no " · 1/2"; TENT/CONF/✓ labels)
  - the feed never writes received_manual
  - missing columns tolerated
  - 0 writes on load
- `pnpm build`. The repo uses npm (package-lock.json); do NOT add pnpm-lock.yaml.
- Playwright in Chrome (channel 'chrome') on local dev with stubbed data, all writes intercepted:
  - drag a chip to another day in month view and in week view, and check the payloads
  - same-day drop makes 0 writes
  - Undo
  - all three statuses via the popup
  - screenshot the three chip styles plus the legend key to `docs/screenshots/tpl-v13/`
- PR body: summary, test count, screenshot list.

## Boundaries
- Desktop only. No secrets or .env. Don't touch other tabs, Line Hours, or existing migrations.
