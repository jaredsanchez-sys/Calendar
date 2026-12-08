# TASK — PR #19 phone fixes for the docked Line plan panel (round 2)

Branch `fix/lh-line-click` (PR #19, head cfd9d94). Desktop passed review on real data, so do NOT change desktop behavior or look (≥ 700px wide must render identically; prove it with before/after screenshots at 1440x900).

## Phone problems found on real data at 390px
1. **The panel table is too wide.** The DONE column is cut off ("Thu 12/1…") and long names wrap over 4 lines. On phone (max-width ~600px), each panel row must be compact: shipment name (single line, ellipsis) + hours + done time on one line, with start stacked underneath in small muted text or dropped. The "Show in list" link and ✎ button must stay tappable.
2. **The panel takes over the screen.** On phone, cap the panel's height at ~40vh, with the rows scrolling inside it. The header ("Line N · X planned" + ✕) stays visible. The focused day must remain visible in the first screen after tapping a bar.
3. **The hour tick labels overlap at the top** (7 8 9… mush). Check origin/main first; it may predate this PR. Either way, fix it on phone: show fewer ticks (e.g. 7, 10, 1, 4) or hide them under ~600px.

## Verify (real browser, required)
Reuse scripts/verify-linehours-ui.mjs (stubs all Supabase calls, so it never touches the real DB). Launch with installed Chrome: `executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'`. NEVER background a command and wait — you're non-interactive and nothing will wake you. Start the dev server with `&`, poll with curl in the foreground, run the script, then kill the server. Use a fixture shipment with a long name (e.g. "Chica (EA 916) Holiday Restock"). At 390x844, assert:
- no panel cell has scrollWidth > clientWidth (except ellipsized names)
- panel height ≤ 45% of the viewport
- the focused day cell is within the viewport after tapping
- no two hour-tick labels overlap (compare bounding boxes)

Save docs/screens/phone2-*.png (panel open + focused, before/after) and desktop2-*.png. Add jsdom tests where feasible.

## Constraints
- View-only: CSS / prototype markup only. No lib/linehours.ts, db.ts, schema or data writes. Other tabs untouched.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Push to fix/lh-line-click (no force-push, no main, no merge). Add a "Phone round 2" section to PR #19's body, keeping the final `🤖 Generated with [Claude Code](https://claude.com/claude-code)` line.
- `npm test` + `npm run build` pass. Print the PR URL last.
