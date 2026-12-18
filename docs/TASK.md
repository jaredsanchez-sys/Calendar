# TASK: Line Hours worklist — shipment names must never be cut off

The `fix/lh-name-truncation` branch is already checked out. When you're done, commit, push, and open a PR against main with `gh pr create`. Do NOT merge it.

## Problem (from Jared)
In the Line Hours work list, the name gets cut off. "EA 940" already loses its final "0", so a name like "Pearl (Illy 923)" would be impossible to read. This is worst for Incoming rows, but fix it for every section.

## Where
- In `lib/prototype.ts` (~L1673), each row's name is an `<input class="lhw-name">` inside `td.lhw-main > .lhw-top`, sitting next to the reorder and focus controls.
- In `app/globals.css` (~L174), `.lhw-name` is `flex:1; min-width:0`. A single-line input clips long text, and the controls and other flex children squeeze it.

## Do
- Show the full name on every row in all sections (On the floor, Incoming, PO, Scrape, etc.) at normal desktop widths of 1280–1920px.
  - Good options:
    - give the name cell more width
    - stop other flex items stealing its space
    - wrap long names onto a second line, e.g. an auto-growing textarea or a contenteditable, while keeping the same save behaviour
  - Pick whichever is simplest and robust.
  - The test cases are "Pearl (Illy 923)", "Doodlebob (NS W1 Truck 1)", "Patrick (Libman Oversize)", and a long 40-character name; all must be readable without clicking.
- Inline name editing must keep working exactly as it does now: the same save trigger and a targeted name-only write. Check what it does today and don't change the write path.
- Don't break the drag handle, the ↑/↓ arrows, the ◎ highlight button, note/type/priority inputs, or the add-row input.
- Desktop only. Don't touch the board or the scheduling.

## Verify (required)
- `pnpm test` all green (currently 277); add a test if one makes sense.
- `pnpm build` passes.
- Do a real-browser check with Playwright and the installed Chrome (channel 'chrome') against local dev, using stubbed data that has long names in Incoming and On the floor.
  - Take screenshots at 1440px and 1280px wide.
  - Assert that each name input/element is not clipped (scrollWidth <= clientWidth, or the equivalent for your approach).
  - Edit a name and confirm the write payload is unchanged from before.
  - Save the screenshots in `docs/screenshots/name-truncation/`.

## PR
- Title: "Line Hours: show full shipment names".
- The body should be in plain English and include the test count and what the browser check showed.
