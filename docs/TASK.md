# TASK — Line Hours: drag-select hour tiles + Excel-style Sum bar

Branch `feature/lh-tile-sum` (off origin/main 6894419). Open a PR only; do NOT merge. Use npm (package-lock.json); never add pnpm-lock.yaml.

## Goal (Jared)
On the Line Hours work list, Jared wants to drag across the per-line hour tiles (the L1–L4 boxes on each shipment row in `tr.lhrow`) and see a total, the way Excel shows "Sum" in the corner.
Example: select only the L1 tiles for Illy 948, 949 and 952 and see `Sum: 11.4 h`, which is 3.3 + 5.1 + 3.0.

Find the tile markup in lib/prototype.ts / lib/prototype-body.ts, the Line Hours row render, and the per-line hours tiles with their Done button.

## Behavior
1. **Drag to select:** mousedown on a tile body, then drag. This selects the rectangle of rows × lines between the start tile and the tile under the pointer, in the row order shown on screen. Selected tiles get a clear highlight that works in both light and dark themes.
2. **Modifiers:** Cmd/Ctrl-click toggles one tile. Shift-click extends a rectangle from the anchor, which is the last tile clicked.
3. **Plain click without dragging** behaves exactly as it does today. If a plain click on a tile body currently does nothing, it may select that single tile.
4. **Selection never starts from an input, select, textarea, button (including the Done button), link, or the row's date/hold/arrival controls.** Those keep working exactly as before. Use an `event.target.closest(...)` guard. Don't preventDefault on those elements. During a drag, prevent text selection.
5. **Sum bar:** a fixed bar at the bottom-right appears while anything is selected and reads `Sum: X h · Count: N · Avg: Y h`.
   - Count is the number of tiles that have hours.
   - Avg is Sum divided by Count.
   - Round all three to 1 decimal.
   - When more than one line is selected, append a per-line breakdown such as `L1 11.4 · L2 42.1`.
6. **What gets summed:** the hours number shown on the tile, i.e. the item's hours for that line.
   - Tiles showing "–" (no hours) can be selected but count as 0 and are left out of Count.
   - **Done tiles are left out of Sum, Count and Avg.** If any are selected, the bar adds `(N done not counted)`. Use exactly that rule and state it in the PR body.
7. **Clearing:** Esc clears the selection. So does a mousedown anywhere outside the tiles and the sum bar.
8. **Re-renders:** keep the selection as a set of `{itemId, line}` keys and re-apply it after each Line Hours render. Drop any keys whose tile no longer exists, without warnings. If nothing remains, hide the bar.

## Hard rules
- **View only.** Zero Supabase writes from any part of this feature. "0 writes on load" still holds.
- Make no changes to the hours math, the Done behavior, the tile text, the board or calendar, or the 3PL / Calendar tabs.
- Keep the pure logic, meaning range-rectangle computation and sum/count/avg/breakdown, in a small pure module (e.g. `lib/lhselect.ts`) so it can be unit tested.

## Tests (vitest)
- **Unit tests for the pure module:**
  - the rectangle for 3 rows × 1 line
  - toggle
  - shift-extend
  - the sum/count/avg/breakdown math, with "–" tiles counted as 0 and left out of Count
  - done tiles left out of the totals and counted in the "done not counted" figure
- **UI tests in tests/linehours-ui.test.ts, using the existing boot/switchToLineHours pattern:**
  - A drag (mousedown → mouseover/mousemove → mouseup) across L1 of 3 rows shows `Sum: 11.4 h` for 3.3/5.1/3.0.
  - Cmd/Ctrl-click toggles a tile on and off.
  - A selection that includes a done tile shows the "done not counted" note, and the done hours are not summed.
  - Esc clears the selection and hides the bar.
  - Clicking the Done button still triggers the same db call as before, with the same payload keys, and does not start a selection.
  - Typing in an input still works.
  - The selection survives a re-render.
  - Across the whole selection flow, no db write function is called.

## Real-browser check (required)
Run Playwright (headless Chrome; if the bundled browser is missing, `channel: 'chrome'` works on this Mac) against a local build with fixture data. Save screenshots to docs/screenshots/lh-tile-sum/:
- a drag across L1 of 3 rows, with the bar showing the Sum
- a selection spanning several lines, with the breakdown
- a selection that includes a done tile
- dark theme

Confirm 0 write requests. Also click the Done button and type in an input, and confirm both still work.

## Done
- `npm ci && npx vitest run && npm run build` all pass.
- Commit and push the branch. Don't commit this TASK.md change if it causes conflicts. Committing it is fine otherwise.
- Open a PR against main titled "Line Hours: drag-select hour tiles with Sum bar".
- Commit messages end with: Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
- The PR body ends with: 🤖 Generated with [Claude Code](https://claude.com/claude-code)
