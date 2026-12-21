# Line Hours Work List — Archive on Clear (Spec v1)

Owner: Jared · Drafted by Main 2026-12-21 · Separate PR from 3PL Inbound (branch `feature/lh-archive`, off main)

## Problem
Clearing a shipment from the Line Hours work list (✕ on the row, or Delete in the edit modal) runs `deleteLineHoursItem`, a hard `delete` on `line_hours_items`. The name, note (POs, history), hours, dates and status are lost. Jared wants a record of every cleared shipment: its notes and the POs it held.

## Rules
1. Nothing is ever lost. Each delete from `line_hours_items` first copies the full row into `line_hours_archive`.
2. Do this with a DB trigger (`before delete ... for each row`), not in app code, so every delete path is covered: the ✕ button, the modal, the calendar-linked delete, and any script.
3. Clearing in the UI stays exactly the same: same button, same confirm. Change the confirm text to "Clear this shipment? It moves to Archive."
4. The archive is append-only from the app. There is no delete button for it.

## Schema: `supabase/13_lh_archive.sql`
(12 is taken by tpl_inbound.)
- `line_hours_archive`:
  - `archive_id` (bigserial pk)
  - `item_id`, `name`, `type`, `date`, `l1`–`l4`, `done_l1`–`done_l4`, `priority`, `note`, `po_status`
  - `row_json` jsonb: the full `to_jsonb(old)`, so future columns are kept too
  - `pos` text[]: PO numbers parsed from name + note with the regex `\b(9\d{2}|\d{3,4})\b` near "PO" or inside parentheses, e.g. "Pearl (Illy 923)" → {923}. Best effort; blank is OK.
  - `cleared_at` timestamptz default now()
  - `cleared_by` text: the row's `updated_by`, or the app user if passed
- Indexes on `cleared_at desc` and gin on `pos`.
- Add the same RLS "open all" policy as the other LH tables.
- Backfill: none. There's nothing recoverable before this ships, except any rows in the existing `snapshots` table, which is optional (see the Nice to have section).

## UI: Line Hours tab
- Add an **Archive** toggle/button next to the work list header. It opens a list of cleared shipments, newest first.
- Columns: Cleared date, Name, Type, POs, Hours (L1/L2/L3/L4), Note (full text, wraps).
- Search box: matches name, note and PO #.
- Row actions:
  - **Restore**: puts the row back into `line_hours_items` with the same id. If that id exists, use a new id. The archive row stays, marked "restored <date>".
  - **Copy note.**
- Read-only otherwise.

## Tests
- Delete via each UI path → an archive row exists with the matching note/name/hours.
- Trigger fires on a raw SQL delete.
- PO parse: "Pearl (Illy 923)" → {923}; "Scrape 12.21" → {}.
- Restore round trip.
- Archive search.

## Nice to have (only if cheap)
One-time import of cleared items that are still in `snapshots` (7-day retention) into the archive, so the last week isn't lost.

## Build rules
- Merge by PR only. No manual Supabase edits.
- Don't touch the `feature/tpl-inbound` branch.
