# Line Hours Calendar — Spec v1 (ARC Ops)

Owner: Jared Sanchez · Drafted by Main 2026-12-03 · Status: APPROVED 12/03
App: arc-ops.vercel.app · Source: GitHub jaredsanchez-sys/Calendar (push to main = prod deploy) · Supabase juwcrmnhnukxkjkkggcn

## 1. Goal
The warehouse sees, per line (1–4), WHEN work is actually workable and how long it lasts, so idle gaps are visible ahead of time and can be acted on. Weekly hour totals are not enough: work that arrives Thursday can't be worked until it's received, verified and picked.

## 2. Scope
- New tab **Line Hours**: one table of work items (input) + a week-view hours calendar (output). One place for current AND incoming work.
- Existing tabs (Calendar, Posted Hours, Inbound Hours, Completed) are NOT changed. Posted Hours keeps feeding the 7-day pallet projection.
- Out of scope v1: logins, month view, auto-feed from POs/shipment plans, splitting a job around a priority job.

## 3. Shift schedule (reuse lib/schedule.ts SCHEDULE exactly, confirmed by Jared 12/03)
| Day | Shift | Breaks | Working time |
|---|---|---|---|
| Mon–Thu | 7:00–4:00 | 8:20–8:30, 10:20–10:30, lunch 11:30–12:00, 1:50–2:00 | 8h 00m |
| Fri | 7:00–1:30 | 9:50–10:00, lunch 11:30–12:00 | 5h 50m |
| Sat/Sun | closed | — | 0 |
All buffers and all work count WORKING time only (breaks, after-hours and weekends skipped).

## 4. Work items (one row each)
| Field | Notes |
|---|---|
| Name | Free text: PO #, scrape name, ARC, anything |
| Type | PO · Scrape · Current |
| Date + time | PO = arrival. Scrape = when verify/upload STARTS. Current = blank |
| Hours L1 / L2 / L3 / L4 | Remaining hours per line, decimals OK, blank = 0 |
| Priority | Checkbox |
| Done | Per line (a line can finish its part before the others) |
| Updated by / at | Name from list, timestamp set automatically on every edit |
| Note | Optional |

Name list: Jared, Allison, Aziel, Katherine, Crystal, Marina, Shane, Mike, Ash (editable in the tab).
Edit access: same as the rest of the app (anyone with the link).

## 5. When work becomes workable (ready time)
- **PO:** arrival + 6h receive/putaway + 2h verify/upload + 1h pick
- **Scrape:** entered time + 2h verify/upload + 1h pick
- **Current:** workable now
Shown on the row as "Workable: Fri 8:00 AM" and updates live when the date/time changes.

Worked examples (must pass as tests):
1. PO arrives Thu 7:00 → received 1:50 PM → uploaded 4:00 PM (end of shift) → picked → **workable Fri 8:00 AM**
2. Scrape starts Tue 7:00 → verified/uploaded 9:10 AM → picked → **workable Tue 10:10 AM**
3. PO arrives Fri 9:00 → receive runs over the weekend → received Mon 9:20 → uploaded Mon 11:30 → **workable Mon 1:00 PM**
4. PO arrives after hours (e.g. Thu 5:00 PM) → buffer starts next shift start (Fri 7:00)

## 6. Scheduling each line (lanes are independent; lines work the same item in parallel)
1. Current work first, from now, in table order.
2. Then incoming items in order of ready time (first ready, first worked).
3. **Priority** items jump ahead of non-priority items that are ready at the same moment the line frees up. They never interrupt a job already started.
4. A line starts an item at the later of (ready time, line free).
5. Line free but nothing ready → **GAP** (empty stretch on the calendar).
6. Any edit recalculates everything after it.

## 7. Burn-down and "not confirmed"
- Current work counts down by working time from its last update (12h typed 7:00 → about 5.8h left at 2:00 PM).
- It never disappears on its own. Only **Done** removes it.
- When the estimate runs out and it isn't marked done, the bar continues as a **striped "not confirmed"** segment, not a gap, until someone marks it done or types new remaining hours (which resets the clock).
- A GAP only shows when there's confirmed nothing to work on.
- Rows show "Updated 7:00 AM by Crystal"; rows not updated in over 1 working day get a stale marker.

## 8. Calendar view
- Week view: Mon–Fri columns, hour ticks inside each day (7, 8 … 4; Fri to 1:30), breaks shaded grey.
- 4 stacked lanes, one per line. Each item is a continuous bar across the days, labeled with the item name and finish time.
- Colors (distinguishable, colorblind-safe): L1 blue, L2 orange, L3 green, L4 purple. Current work = light shade of the line color; incoming = full shade; not confirmed = striped; gap = empty with a red outline and "GAP 3.5h".
- "Now" line across all lanes. ◀ / ▶ to change week, "This week" button.
- Hover/tap a bar: name, type, hours, workable at, start → finish.
- Summary per line above the lanes: hours of work queued, runway (workable now), first gap (day/time + length).

## 9. Data
New Supabase table `line_hours_items` (+ `line_hours_people` for the name list). Separate from posted_rows, so line 4 needs no change to existing tables. Migration SQL ships as `supabase/04_line_hours.sql`, run in the Supabase SQL editor like 02/03.
Writes: per-row upsert (same pattern as the existing surgical writes), 10s poll for other users' edits.

## 10. Build + verify
- Builder: Les (coding lane), on a branch, PR + Vercel Preview first; Jared checks Preview before merge to main.
- Tests: the 4 worked examples above, scheduling (first-ready, priority, gap, not confirmed), Friday short day, weekend skip.
- Main verifies the Preview against this spec before it goes to Jared.
- Rollback: revert the merge commit; table is new so nothing existing is touched.
