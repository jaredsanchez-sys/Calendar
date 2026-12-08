# TASK — Line Hours: shipment focus + calendar↔shipment mapping (view-only)

Repo state: main f1599da (PRs up to #17). Read lib/prototype.ts Line Hours section (month calendar ~L1550+, line popup `lh-pop`, segment merge ~L1615) and lib/linehours.ts before coding.

## Problem (from Jared)
On the Line Hours month calendar each line's day bar is one solid block (e.g. "8.0h") even when several shipments make it up. Clicking a line opens the "Line N · X planned" popup listing shipments (Hours/Start/Done). He can't see which part of the calendar belongs to which shipment. His words: "when you click a link it segments it from all the planned shipments so it's easy to view and doesn't make it super complicated. create a way to map it to the shipment as well."

## Build
1. **Per-shipment boundaries in day bars.** Each line's day bar shows thin dividers between shipments (by itemId from the existing work segments). Keep it visually quiet: the default look stays close to today's, no new colors per shipment.
2. **Focus mode.** In the Line popup, each shipment row is clickable. Clicking it focuses that shipment: on every day and every line it touches, its portion of the bar is highlighted and labeled "<name> · <hours that day>h"; everything else on the calendar is dimmed. A "Focused: <name> ✕" chip at the top of the calendar exits focus; clicking the same row again or pressing Esc exits too. Focus survives the 10s poll / re-render and month navigation (keyed by item id; if the item disappears, clear focus).
3. **Reverse mapping.** Hovering a shipment's part of a bar shows a tooltip (name, type, hours that day, start → finish). Clicking/tapping it focuses that shipment AND offers "Show in work list" which switches to/scrolls to that item's row in the Line Hours work list and briefly highlights it. Must work on touch (tap), not just hover.
4. Do NOT add the Google Sheet link (out of scope v1).

## Hard constraints
- View only. Do not change scheduling math in lib/linehours.ts (reading/exporting existing segment data is fine). Do not change lib/db.ts writes, Supabase schema, or anything writing line_hours_items (a sheet sync writes l1–l4/type/date/note every 5 min).
- Don't change other tabs. Existing tests must pass unchanged. Add tests (tests/ jsdom pattern like linehours-ui.test.ts): dividers render per item, focus highlights only that item across days/lines and dims others, Esc/chip clear focus, reverse click focuses correct item and jumps to its row, focus cleared when item disappears.
- Branch `feat/lh-shipment-focus`; commit (end messages with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`), push, open a **draft** PR to main with plain-English body + test results, ending with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`. Never push main, never merge, never force-push. No .env, no secrets.
- `npm test` and `npm run build` must pass before the PR. Print PR URL last.
