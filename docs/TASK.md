# TASK — Calendar PO event date → Line Hours incoming date (write-through)

Full request: docs/EVENT_DATE_SYNC_REQUEST.md (from main, Jared's ask). Read it first, then lib/poconfirm.ts (matchEvent/normPo/extractPoNumbers/parseTitleTime/poStatus), lib/db.ts (upsertLineHoursItem ~856, po_status retry logic), lib/prototype.ts: the event save paths (~line 680-740, plus drag/drop at ~350: `ev.date=cell.dataset.date;void db.upsertEvent(ev)`), and the Line Hours work list (~1570) and edit form (~2019). Branch: feat/lh-event-date-sync (already checked out, off main f9c3811).

## Build
1. **Pure helper (new, e.g. lib/eventsync.ts, fully unit-tested):** `planDateWriteThrough(before, after, items, now)` takes the event before and after the save, and returns the item updates `[{id, date, updatedBy:'Calendar', updatedAt}]`.
   - Fire only if `after.type` is `inbound` or `ib_tent`, AND the date or type changed versus `before`. Create (before = null) does NOT fire. An edit that changes neither date nor type does NOT fire.
   - Match items event→item by reusing poconfirm's matching: PO-number match on ship or po, comma lists and ranges, brand only as a tie-break. Use the SAME logic; don't fork it. Only `type==='PO'` items. Scrape, Current and others are never touched.
   - If several items match, update all of them.
   - New date, all in America/Los_Angeles:
     - `ib_tent`: event day + the item's existing PT time of day; 7:00 AM if the item has no date.
     - `inbound` with a parsed title time: event day at that time.
     - `inbound` with no time or TBA: event day + the item's existing time (7:00 AM if none).
   - Arrival-unknown items (date null) get the new date, which clears unknown.
   - Never change hours, po_status, name, note or anything else.
   - Skip an item whose computed date already equals its current date.
2. **Wire it** into EVERY place an existing event's date or type is changed by the user: the event edit-form save(s) and calendar drag/drop. Find all of them, grep for upsertEvent.
   - Capture a shallow copy of the event BEFORE `Object.assign` or the mutation.
   - Apply the updates to in-memory `lhItems` and persist each through the existing Line Hours item save (lhSaveItem / db.upsertLineHoursItem). That save carries po_status through and keeps the missing-column retry. Then re-render Line Hours if it's visible.
   - Do NOT wire it into automatic/bulk paths (auto bid marker, upsertEvents seeding, sheet sync, plan promotion). Only user edits.
   - Toast "Updated Line Hours: Illy 921, Illy 922" when ≥1 item changed. Use the app's existing toast helper if there is one; otherwise add a small one in the same style. No match: nothing, and no error.
   - If Line Hours items aren't loaded yet when the event is saved, load them first (or skip silently if the tables are missing).
3. **Mismatch pill:** "calendar says MM/DD" now shows ONLY when the dates differ AND the item's `updatedBy !== 'Calendar'`, i.e. it was hand-edited after the sync.
4. **Labels:** rename "Arrival date & time" to **"Incoming date & time"** in the edit form label and the work-list date input title. Scrape keeps "Verify / upload starts". In the work list, put a small "Incoming" label on the date input, next to the existing "Workable <date>" text, so the two read as clearly different.

## Tests (Vitest)
- planDateWriteThrough:
  - ib_tent date change keeps the item's time
  - ib_tent on an undated item gives 7:00 AM PT
  - inbound + "EA 919 - 9 AM" gives event day at 9:00 PT
  - inbound TBA keeps the item's time
  - an arrival-unknown item gets a date
  - no match gives []
  - Scrape is never touched
  - multiple matches update all
  - create (before=null) gives []
  - a notes-only edit gives []
  - a type change ib_tent→inbound with a time on the same day fires and sets the time
  - po_status/hours are absent from the output
  - an Illy 922/923 range or list match
- UI (jsdom, mocked db): editing an inbound event's date in the event form calls `upsertLineHoursItem` with the new date and `updatedBy 'Calendar'`, and hours/po_status are unchanged. Drag/drop does the same. The toast text appears. The mismatch pill is hidden when updatedBy is Calendar and shown when it isn't. The label reads "Incoming date & time".
- All existing 216 tests stay green; update any that asserted the old label.

## Browser check (required)
`npm run build`, start `npx next start -p 3001` and wait with a curl loop, then run `node scripts/verify-linehours-ui.mjs` and kill the server. Extend that script; it stubs Supabase and NEVER hits the real DB. Edit a stubbed inbound event's date (and drag one if feasible), and assert the stubbed line_hours_items upsert body contains ONLY the expected date/updated_by changes. Screenshot the toast plus the Line Hours row showing the "Incoming" and "Workable" labels → docs/screens/event-date-sync.png, and the edit form → docs/screens/event-date-sync-form.png. Use installed Chrome (`/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`); never download Chromium. Desktop 1440x900.

## Hard rules
- NEVER background a command and wait for it. Everything runs in the foreground.
- No schema change, no SQL, no real-DB access, no .env changes. lib/linehours.ts math is untouched. The only line_hours_items fields this feature changes are date, updated_by and updated_at.
- `npm test` and `npm run build` pass.
- Commit with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`, push the branch, and open a DRAFT PR to main titled "Line Hours: calendar PO event date writes through to incoming date".
  - The body must flag the debatable choices for Jared to veto:
    - moving an event date clears Arrival unknown
    - 7:00 AM default
    - all matching items are updated
    - only user edits trigger it
  - The body ends with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
- No merge, no push to main, no force-push. Print the PR URL last.
