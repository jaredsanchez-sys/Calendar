# TASK — Search box on the 3PL Inbound tab (find a PO number)

This builds on top of `feature/tpl-dup-po`, the duplicate-PO warning. Use the branch `feature/tpl-search`, made off that branch.
Open a PR only. Do not merge. Use npm (package-lock.json) and never add a pnpm-lock.yaml.

## Why
The main calendar has a search box (`#calSearch`, which filters by name, PO or ARC). Jared wants the same on 3PL Inbound so he can look up PO numbers.

## What to build
1. **Search box** in the 3PL Inbound toolbar.
   - Match the look of `#calSearch`: same size and style.
   - Placeholder: "Search PO#, supplier, location…".
2. **Filters as you type, like the calendar:**
   - Chips that don't match are hidden in month and week views.
   - An empty box shows everything.
   - The search is case-insensitive.
3. **What it matches:**
   - PO number. A partial match works ("94" matches 941 to 946), and a leading "PO" or "#" is ignored.
   - Supplier.
   - Location code and location name.
   - Private note, including truck text.
4. **Results list under the box**, shown whenever the box has text.
   - The search finds a PO even when it's in another month.
   - Each row reads "[status badge] PO 945 · Tuffy's · ONT · Tue 12/29".
   - Sort by arrival date and cap the list at 50 rows.
   - Clicking a row jumps the calendar to that PO's month or week, highlights the chip, and opens its popup.
   - When nothing matches, show "No 3PL POs match '…'".
5. **Works with the existing location legend toggles.**
   - Hidden locations stay hidden.
   - If the only matches are hidden, the results list still shows them, greyed, with "(location hidden)".
6. **Clear:** Esc or an ✕ in the box clears the search.
7. **The search text is not saved.** A reload clears it.

## Hard rules
- **Zero database writes.** The search only filters data that's already loaded.
- 0 writes on load still holds.
- **Don't change:** chip text, status styles, the ⚠ duplicate badges and banner, or the drag behavior.
  - Drag still works on chips that are visible while filtered.

## Tests (vitest)
- Pure matcher function in lib/tplinbound.ts:
  - partial PO match, and a "PO 945" / "#945" style query
  - supplier, location and note matches
  - case-insensitive matching
  - an empty query matches everything
- UI tests:
  - typing filters the chips
  - the results list appears with rows sorted by arrival date
  - clicking a row opens the popup and changes the month
  - Esc clears the search
  - the no-match message appears
  - no db write calls

## Real-browser check (required)
Run Playwright against a local build with fixture data. Save screenshots to docs/screenshots/tpl-search/:
- the empty box
- "945" typed, showing the results list
- a click on a result from a different month, with the popup open
- the no-match message
- the dark theme

Confirm there are 0 write requests.

## Done
- `npm ci && npx vitest run && npm run build` all pass.
- Commit and push.
- Open a PR against main titled "3PL Inbound: search by PO#, supplier, location". In the body, note that it stacks on the dup-PO PR.
- Commit messages end with: Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
- The PR body ends with: 🤖 Generated with [Claude Code](https://claude.com/claude-code)
