# TASK — Flag a PO that's on both the ARC calendar and 3PL Inbound

Branch: `feature/tpl-dup-po`, which is already checked out off main. Open a PR only. Do not merge.
Use npm (package-lock.json). Never add a pnpm-lock.yaml.

## Why
A PO arrives at ARC (it's on the main calendar as an inbound event) OR at a 3PL (it's in `tpl_inbound`), never both.
When it shows up in both places, someone put it in the wrong location. Jared wants the app to flag it so a person can fix it.

## Live data today (read-only check, 12/22): 3 real duplicates
These should all be flagged:
- PO 945: calendar 12/29 inbound "Tuffy's 945 8am", and 3PL ABONTARIO 12/29.
- PO 941: calendar 1/4 inbound "Tuffy's 941 8 am", and 3PL ABFTWORTH 12/29.
- PO 946: calendar 1/4 ib_tent "Tuffy,s 946" (note the comma typo), and 3PL ABONTARIO 12/29.

No other calendar event matches any tpl_inbound PO.

## Rules (pure logic in a new `lib/dupo.ts`, unit-tested)
- `findDuplicatePos(events, tplItems)` returns one entry per duplicated PO number: `{ po, events: [...], tplItems: [...] }`.
- **Calendar side:** only events with type `inbound` or `ib_tent`.
  - Get the PO numbers from BOTH `po` and `ship` using the existing `extractPoNumbers` in lib/poconfirm.ts. It strips times like "8am".
  - Match on the PO **number only**, ignoring brand, because Neato PO numbers are unique across brands and "Tuffy,s" has to still match.
- **3PL side:** match on the tpl_inbound `po`, normalized to digits.
  - Skip rows that display as received (use the existing displayReceived/coalesce). A finished delivery isn't worth flagging.
- **Ranges:** if a calendar title covers a numeric range (e.g. "SF 883-901"), every number in it counts, the same way extractPoNumbers already expands it.
- **Dates:** a different date on each side is still a duplicate. The PO number is what matters, not the day.

## UI (display only)
1. **Both chips get a ⚠ badge**, on the calendar event and the 3PL chip, in month and week views.
   - Its tooltip reads: "PO 945 is also on <the other place, with date/location> — one of these is in the wrong location."
   - Use a red/amber outline that is readable on the dark theme.
2. **A banner at the top of the 3PL Inbound tab AND the main calendar view**, only when duplicates exist.
   - Text: "⚠ 3 POs are on both the ARC calendar and 3PL Inbound: 945, 941, 946. Each should be in only one place."
   - Each PO in the banner is clickable and jumps to/opens that PO's 3PL popup.
3. **The 3PL popup** for a duplicated PO shows a warning line naming the matching calendar event(s): date + title.
4. **Live updates:** the flag disappears as soon as the duplicate is fixed, e.g. after an event is deleted/edited or the 3PL row is dragged or marked received. Recompute on each render from current state. No reload needed.

## Hard rules
- **Zero database writes from this feature.** No new tables, no migration, and no change to any write payload. It only reads data already loaded.
- **0 writes on page load** still holds.
- Don't change existing chip text, the status styles, or the legend, except for adding the ⚠ badge.

## Tests (vitest)
- Unit tests for findDuplicatePos:
  - The 3 live cases above, including the "Tuffy,s 946" comma typo and a time-in-title case.
  - Only `po` is set; only `ship` is set.
  - Brand mismatch still matches.
  - A received tpl row is skipped.
  - Non-inbound event types (e.g. outbound) are ignored.
  - A range title matches.
  - No duplicates gives an empty result.
- UI tests:
  - The banner appears with the right count and POs.
  - The ⚠ badge is on both chips.
  - The popup warning line appears.
  - The banner is gone when there are no duplicates.
  - Rendering makes no db write calls.

## Real-browser check (required)
- Extend or copy scripts/verify-tplinbound-v13.mjs: run against a local build with fixture data matching the 3 live cases.
- Take screenshots to docs/screenshots/tpl-dup-po/:
  - the banner on the 3PL tab
  - the banner on the calendar
  - a flagged 3PL chip
  - a flagged calendar event
  - the popup warning
  - the dark theme
- Confirm 0 write requests in the network log.

## Done
- `npm ci && npx vitest run && npm run build` all pass.
- Commit and push the branch.
- Open a PR against main titled "Flag POs that are on both the ARC calendar and 3PL Inbound".
- End the PR body with: 🤖 Generated with [Claude Code](https://claude.com/claude-code)
- Commit messages end with: Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
