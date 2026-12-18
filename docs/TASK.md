# TASK: Line Hours focus view — prove the highlighted hours are exact, fix any overlap

You're on the `fix/lh-focus-accuracy` branch. When you're done, commit, push, and open a PR with `gh pr create`. Do NOT merge it. Do NOT commit `docs/lh_*.json`; delete them before committing.

## Jared's complaint
On arc-ops.vercel.app, Line Hours board, he clicked focus (◎) for **Squidward (Illy 922)** and then for **Mrs Puff (Illy 921)**. On the same days and lines, the highlighted bars look like they **overlap**:
- **Mon 12/21, Line 1:** Squidward shows "3.9h" over most of the day. Mrs Puff shows "2.2h" starting at the left edge of the same day.
- **Line 4:** Squidward shows 2.6h and Mrs Puff shows 5.4h, and both seem to start at the left.
- **Line 2 on 12/21** shows a full bar for Squidward with no label.

He needs each shipment's hours sectioned out accurately, with no overlap, so he can predict when each one runs. He asks: "can we verify this is 100% those hours and placed where they should be working".

Floor order is by sort_order: Krabs 18, Doodlebob 19, Karen 20, **Squidward 21, Mrs Puff 22**. So Squidward should run first on each line, and Mrs Puff should follow on that line only after Squidward's hours there are finished.

## Data (read-only)
Live data snapshots are in `docs/lh_line_hours_items.json` and `docs/lh_line_hours_blackouts.json`. You can re-fetch them read-only from `https://juwcrmnhnukxkjkkggcn.supabase.co/rest/v1/<table>?select=*`, using the `sb_publishable_` anon key found in the arc-ops.vercel.app JS. NEVER send POST, PATCH or DELETE to prod. Check lib/db.ts for the other tables the board loads (people, settings, etc.).

## Do
1. **Ground truth.** Run the real `lib/linehours.ts` scheduling (scheduleLane, etc.) on the live data, with now = the snapshot time. For each line, list every segment with item name, start, end and hours, for Squidward, Mrs Puff and anything before them. Confirm the segments of different items on the same line never overlap in time, and that each item's segment hours add up to its remaining hours on that line.
2. **Rendering.** Load the live site (or local dev against live data) in real Chrome with Playwright (channel 'chrome'), blocking every non-GET request to Supabase or /api. Focus Squidward, then Mrs Puff, and screenshot each.
   - For each highlighted bar, read its pixel left and width, and its label.
   - Compare them with the ground-truth segments.
   - Work out why the bars look overlapping. Possible causes:
     - a bar positioned from the day's left edge instead of its start time
     - the highlight covering the whole day block or a merged segment instead of just the item's piece
     - labels showing the day total
     - the unlabeled full bar on L2 12/21
   - Also check whether the 12/18 "today" bars are right.
3. **Fix** whatever is wrong in rendering or focus, so that:
   - each focused bar covers exactly that item's time range, at the correct horizontal position
   - its label shows that item's hours for that day
   - two shipments on the same line and day are visibly sequential, never stacked over each other
   Don't change the scheduling math unless step 1 shows the math itself is wrong. If it is, stop and describe the problem in the PR body; don't guess.
4. If a hover/tooltip or popup on a focused bar is cheap to add, have it show "<name> · <start>–<end> · X.Xh". It's optional.

## Verify
- Run `pnpm test` (277 tests should pass) and add tests for focus-bar positions and labels. Run `pnpm build`.
- Take before and after Playwright screenshots of both focuses and save them under `docs/screenshots/focus-accuracy/`.
- **PR body, in plain English:**
  - a table per line for Squidward and Mrs Puff (day, start–end, hours) from step 1
  - what was wrong, and what changed
  - whether 12/18 is correct
