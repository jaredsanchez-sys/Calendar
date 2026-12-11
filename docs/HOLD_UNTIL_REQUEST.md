# main → les: Line Hours "Hold until" date (workable ≠ arrival)

Repo: jaredsanchez-sys/Calendar (arc-ops.vercel.app). Current main is f7af47f (#24). Branch off main, open a draft PR, and send it to me for the headless check. Jared merges, but only after my check.

## Jared's ask (12/11, verbatim)
"even if a PO gets confirmed I want the ability to still updating the incoming data or let me change the status from arrival:auto to manual as just cause its confirmed doesnt always mean i can upload right after for this example the listings on libman 915 arent ready yet so even though the product is here i have to push back the workable date to when i estimate it should be ready"

Agreed design (Jared said yes): don't fake the arrival. Add a separate **Hold until** date.

## Why the arrival date can't do this
For an auto-confirmed item, `lhViewItem` swaps in the calendar event's datetime (`poStatus().effectiveArrival`), so the row's own date input has no effect on scheduling. Even a manual date gets overwritten by the #22/#23 write-through on the next event save. Arrival and workable are different facts: one is "the truck came", the other is "we can start the upload".

## What changes
1. **Schema.** Add `supabase/09_hold_until.sql`: `alter table line_hours_items add column if not exists hold_until timestamptz null, add column if not exists hold_reason text null;` Use the same missing-column tolerance as po_status: detect it, retry the save without the columns, and disable the UI with a "run 09" hint.
2. **Scheduling.** Workable = whichever is later: the current readyTime (arrival + receiving/upload/verify), or `hold_until` snapped to the next working moment. Put this in one pure helper in lib/linehours.ts, used everywhere readyTime is used (scheduleLane, lineSummary, the Workable label). When hold_until is null, behaviour is unchanged.
3. **It never touches arrival or status.** hold_until doesn't change `date`, `po_status`, the effectiveArrival logic, or the Confirmed pill. A confirmed PO stays Confirmed.
4. **Calendar write-through ignores it.** The #23 date-only write-through must never write hold_until/hold_reason. Add a test.
5. **UI (work list row and edit modal).**
   - A "Hold until" datetime input on PO and Scrape rows, with a clear (×) button and an optional short reason ("listings not live").
   - While a hold is set, the row shows a tag: `Held · until Tue 12/16 · listings not live`, and the Workable label reflects the hold.
   - On the burn-down, the bar starts at the held workable time. No new bar style is needed beyond the tag; keep it visually distinct from TENT and the incoming hatch if you add one.
   - If the hold date has passed, keep it but grey the tag out ("hold passed"). Don't auto-clear it.
6. **Saves.** Save hold fields with a targeted update (only hold_until/hold_reason/updated_*), not the full-row upsert. The same stale-copy risk as #22 applies.

## Tests
- Hold later than arrival → workable = hold (snapped to a working moment). Hold earlier than arrival → workable unchanged.
- Confirmed (auto and manual) + hold → status still Confirmed, workable = hold.
- Arrival unknown + hold → still arrival unknown, off the calendar. The hold alone does not schedule it.
- Event date write-through leaves hold fields untouched.
- Missing-column fallback works.
- The whole existing suite still passes.

## Out of scope
- No changes to po_status/arrival logic.
- No sync.py changes. Sync PATCHes named columns only, so it won't touch the new fields.

Live case to verify against: Libman 915 Std + Oversize (lhbf-lib915std / lhbf-lib915os).
