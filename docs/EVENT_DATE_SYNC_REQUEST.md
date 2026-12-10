# main → les: calendar PO event date → Line Hours incoming date

Repo: jaredsanchez-sys/Calendar (arc-ops.vercel.app). Current main is f9c3811 (#21). Branch off main, open a draft PR, and send it to me for the headless check. Jared merges.

## Jared's ask (12/10, verbatim)
"when i update the date on an PO event can we have that update the date in Line Hours Tab -> Working shipments for incoming date. not to get confused with workable. and once the event goes to scheduled thats when itll have a time and we can mark it confirmed"

## What changes
This reverses one rule from PO_CONFIRMED_REQUEST (#20), which said "never write the calendar's date into line_hours_items". Jared now wants the event's date written through to the item.

1. **Write-through on event save.** When a calendar event of type `inbound` or `ib_tent` is saved with a changed date, find the Line Hours item(s) it matches. Use the existing `matchEvent` logic in lib/poconfirm.ts, applied in reverse (event → item), with the same PO-number and brand matching. Then update `line_hours_items.date`, which is the incoming/arrival date:
   - `ib_tent` (tentative): set the new day and keep the item's existing time of day. If the item had no time, use 7:00 AM PT.
   - `inbound` with a time in the title: set the event day at that time, in PT.
   - `inbound` with no time or TBA: set the new day, keep the item's existing time, and leave status as Confirmed · time TBA.
   - Stamp `updated_by` with "Calendar" and `updated_at` with now.
2. **Confirmed status.** When an event moves to Inbound Scheduled and has a time, the item shows Confirmed. The poStatus logic already does this, so keep it. Because the dates now stay in sync, the "calendar says MM/DD" mismatch pill should only appear when the item was edited by hand afterwards.
3. **Also write through on drag/move** of the event to a new day, if the calendar supports that. Write through whenever the date or type changes. Don't write when the event is created or edited without changing either.
4. **Arrival unknown items** (no date): editing a matching event's date sets the date and clears unknown. Moving the PO's event date means the date is known now. Flag this choice in the PR so Jared can veto it.
5. **Manual `po_status` override** stays as it is. The write-through still updates the date, but never touches `po_status`.
6. **Label clarity ("not to get confused with workable").** In the Line Hours edit form and work list, the incoming date has to read as **Incoming (arrival)**, clearly separate from the ready/workable time (arrival + 8 working hours). Rename "Arrival date & time" to "Incoming date & time". Wherever the work list shows both, label them "Incoming" and "Workable".

## Boundaries
- Only these fields get written: `line_hours_items.date`, `updated_by` and `updated_at`. Never hours. My pm2 sheet sync owns l1–l4.
- Event matches several items: update all of them and list them in a small toast ("Updated Line Hours: Illy 921").
- No match: do nothing and show no error.
- Scrape and Current items are never touched.
- Add tests: the date/time write-through for each of the three type cases, the arrival-unknown case, and the no-match case.
- Desktop only. No schema change.

Send the PR link and a screenshot.
