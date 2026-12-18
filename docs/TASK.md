# TASK: Line Hours focus: tiny slices must not overlap neighbours; explain unscheduled rows

You're on the `fix/lh-focus-slivers` branch, based on origin/main. When you're done, commit, push, and open a PR with `gh pr create`. Do NOT merge it.

## Findings from main's live check (prod, writes blocked)
On the board, 28 of 30 focused day/line slices match the scheduleLane ground truth. The 2 that fail are both 0.1h (6-minute) slices of Scrape 12.21:
- **12/22 L3:** scheduled 10:50–10:56, but drawn 10:50–11:01.
- **12/28 L2:** scheduled 7:00–7:06, but drawn about 7:03–7:13. That **overlaps EA 940**, which starts at 7:06.

**Cause:** a 4px `min-width` on `.lh-seg-on`, and possibly other segment classes, stretches tiny slices. Some segment edges also sit about 3 minutes in from the 7:00 and 16:00 axis edges. The left edge looks offset, so check how the left and width percentages are computed against the day's working window.

Jared's rule: the board must section each shipment's hours exactly, with no visual overlap, for EVERY shipment.

## Do
1. **Draw every segment at its exact position.** Its left and width come from its start and end within the day's working window, with no inward offset at 7:00 or 16:00.
   - If you keep a minimum visible width for tiny slices, it must never cover a neighbouring segment. Cap it at the gap to the next and previous segment, or use a thin marker that stays inside its true range.
   - Correctness beats visibility: a sliver narrower than 4px is fine.
   - Labels and tooltips are unchanged.
2. **Rows with hours but no board segments:** HS 906, SF 910, Illy 917 and Oversize 12.31.
   - Find out why scheduleLane gives them none. Is the date or arrival missing? Are they past the horizon? Something else?
   - Do NOT change scheduling.
   - Make ◎ on such a row do something honest instead of nothing. For example, the focus bar says "<name> · not on the board: <reason>", where the reason is something like "no arrival date" or "beyond the 4-week view".
   - List the reason for each of the four in the PR body. Get them from read-only live data: use the anon `sb_publishable_` key from the arc-ops.vercel.app JS, GET only, never POST, PATCH or DELETE.
3. Don't touch the scheduling math (lib/linehours.ts scheduleLane and lib/schedule.ts) beyond what step 2 strictly needs to *read* a reason.

## Verify
- `pnpm test` (currently 280). Add tests:
  - A segment's left and width match its start and end exactly, including segments that start at 7:00 and end at 16:00.
  - A 6-minute slice right next to another segment doesn't overlap it in pixels.
  - ◎ on an unscheduled row shows its reason.
- Run `pnpm build`.
- **A Playwright check in Chrome (channel 'chrome'),** running local dev against live prod data, with every non-GET request to Supabase or /api blocked:
  - Click ◎ on every item that has segments.
  - For each day and line, compare the bright pixel range to scheduleLane's start and end; it must be within 1 minute.
  - Assert there's no pixel overlap between different items on the same line and day.
  - Assert there are 0 writes.
  - Save the script as `scripts/verify-focus-all.mjs` and put the results table in the PR body.
- Save screenshots of the Scrape 12.21 slices to `docs/screenshots/focus-slivers/`.
