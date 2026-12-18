# TASK: Line Hours worklist — upload order, manual reorder, highlight on board

Branch: `feat/lh-worklist-order` (already checked out). Commit and push this branch, then open a PR against main with `gh pr create`. Do NOT merge.

## Goal (Jared's words)
"the worklist view should be ordered from when it was uploaded but it should also let me change it around in case one ends up getting put in front of another. I also want to make it so I can click somewhere on the work list shipments and it'll highlight those hours on the board."

## Context (already in code)
- `lib/prototype.ts` renderLineHoursItems (~L1629): "On the floor" = `lhItems.filter(it=>it.type==='Current')`, no sort, so it follows DB `sort_order`.
- `lib/linehours.ts` scheduleLane (~L390): Current items are scheduled first in table order (= sort_order). List order == board order. Keep it that way.
- `lib/db.ts`: items loaded `.order('sort_order')` (~L855). `setLineHoursItemOrder(orderedIds)` (L938) writes sort_order=index; no Line Hours UI uses it yet.
- A drag-reorder pattern already exists for the posted/inbound tables (prototype.ts ~L1174-1222). Reuse it.
- Focus mode: `lhFocusId` (L131), toggle ~L1815 re-renders renderLineHoursCalendar, `#lhFocusBar` ~L2046, click handler ~L2293. Today it's only reachable from the calendar popup (`data-lh-focus`).
- Current prod sort_order is junk: Plankton 0, Mrs Puff 2, Patrick 5, Squidward 6, Mr Krabs 6 (tie), Doodlebob 16, Karen 17.

## Hard rules (past bugs came from breaking these)
- **Writes are targeted.** Reorder and the new-Current stamp may write ONLY `sort_order` (plus `updated_at`/`updated_by` if the existing helpers do that). Never upsert a whole row; that once clobbered hours. Read `setLineHoursItemOrder`. If it upserts full rows, change it to per-row `.update({sort_order}).eq('id',id)`, or a minimal equivalent. Unit tests must assert the exact write payload keys.
- No manual Supabase edits. Schema and data changes go in a new migration file, applied by the db-migrate GitHub Action on merge.
- No writes on page load. Keep the 0-writes-on-load behavior (see scripts/verify-no-write-on-load.mjs).
- Don't change scheduling math other than order.
- Existing inline edits must keep working (name/type/priority/note inputs and others). Clicking inside an input/select/button must not trigger highlight or drag.
- Desktop only. No phone layout work.

## Output
1. **Upload order: migration `supabase/11_lh_floor_order.sql`.**
   - Backfill sort_order on the Current rows in this order: Plankton (`lhbf-ea919`), Patrick (Libman Oversize), Mr Krabs (NS 902 remeasure), Doodlebob (`lhbf-doodlebob902`), Karen (`lhbf-karen902`), Squidward (`lhbf-illy922`), Mrs Puff (`lhbf-illy921`).
   - Get Patrick's and Mr Krabs's real ids from a read-only anon REST query: `curl -s "https://juwcrmnhnukxkjkkggcn.supabase.co/rest/v1/line_hours_items?select=id,name,type,sort_order,created_at&order=sort_order" -H "apikey: $K"`. The anon key is the `sb_publishable_...` string in the deployed JS; fetch arc-ops.vercel.app and grep its JS chunks for it. READ ONLY: no POST/PATCH/DELETE against prod.
   - Update by explicit id. The script must be idempotent and touch only `sort_order`.
   - Pick values so these 7 come out in that order, above any non-Current row's value, and so future max+1 stamps land after them. E.g. set them to (current max sort_order across all rows)+1..+7, computed in SQL.
2. **New Current → end of floor.** When the app changes a row's type to Current (the type select), write `sort_order = max(sort_order of Current rows)+1`, and update local state so the list and board reorder at once. Main's sync.py already does the same on its flip; don't touch sync.
3. **Manual reorder.** A drag handle on On-the-floor rows, using the existing posted/inbound drag pattern. Small ↑/↓ buttons are fine as well or instead if drag is flaky. On drop:
   - reorder `lhItems` locally
   - persist via setLineHoursItemOrder (made targeted per the rules above)
   - re-render the list and the board, so the board reschedules in the new order immediately
   Only changed rows need writing; writing the full list is acceptable if it's targeted sort_order-only.
4. **Highlight on board.** Every worklist row, in all sections, gets a clickable target: a small "◎" highlight button, or the name area outside any input. Clicking it:
   - toggles `lhFocusId` for that item
   - re-renders the board and scrolls it into view
   - marks the active row in the list
   Clicking again, or the focus bar ✕, clears it. Reuse the existing focus logic.

## Tests / verification (required before pushing)
- `pnpm test` all green (currently 266). Add tests for:
  - the order of On-the-floor rows
  - the reorder → order array + write payload keys (sort_order only)
  - the new-Current stamp of max+1 + payload keys
  - the highlight toggling lhFocusId
- `pnpm build` passes.
- **Real-browser check (Playwright with the installed Chrome, channel 'chrome')** against local dev with stubbed data: 7 Current rows in the order above plus a few PO rows. Screenshot each:
  - (a) floor list order, and board lane order matching it
  - (b) drag Mrs Puff above Squidward → list and board reorder, and the write payload is sort_order only
  - (c) click highlight on Squidward → only its hours emphasized; click again clears
  - (d) typing in a note input doesn't drag or highlight
  Save screenshots under `docs/screenshots/worklist/`, or attach them to the PR. Don't commit large binaries if they're over a few hundred KB each.
- Run scripts/verify-no-write-on-load.mjs if it works locally.

## PR
- Title: "Line Hours worklist: upload order, reorder, highlight on board".
- Body: a plain summary, the migration description, the test count and what the browser check showed.
- Commit and push when done.
