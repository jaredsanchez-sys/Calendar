# TASK — Line Hours: fix "clicking a line does nothing" + line plan must not cover the calendar

Repo: main 51d18ac (PR #18 shipment focus is live). Code: lib/prototype.ts Line Hours section (lhOpenPop ~L1645, lhToggleFocus, lhFocusFromCalendar, lhJumpToWorkListRow, #lhCalendar click handler ~L2038, #lhPop handler, document-level click/scroll/Esc listeners at the end), app/globals.css, lib/prototype-body.ts.

## Owner report (Jared, live site, today)
1. "It doesn't do anything when I click a line."
2. "When I click a line I don't want the popup to appear in front of the day I'm looking at."

## Likely causes (confirm by reproducing — don't trust this list)
- Since #18, multi-shipment bars are fully covered by `<i data-lh-seg>` slices. Clicking a bar now hits a slice → lhFocusFromCalendar → focus + smooth scrollIntoView to the work list. The Line plan no longer opens from the calendar at all, and the page jumps away from the calendar. The `scroll` listener closes the popup on any scroll.
- lhToggleFocus now closes the popup when focusing from a popup row.
- Clicking the same slice twice toggles focus off.

## Step 1 — Reproduce in a real browser FIRST
Playwright's Chromium is installed (~/Library/Caches/ms-playwright/chromium-1148). Use `npx playwright` or `playwright-core` as a devDependency (no global installs, no brew/sudo). Run `npm run dev` and load the Line Hours tab with fake data: stub the Supabase calls/network in the page, or add a test-only seed mode that never touches the real DB. NEVER write to the real database. Click a line's day bar (multi-shipment and single-shipment), a line summary card, and a shipment row in the plan, at desktop (1440x900) and phone (390x844, touch) sizes. Write down what actually happens. Save before-screenshots to docs/screens/before-*.png.

## Step 2 — Product behavior to build (decided; don't change it)
- **Tap any part of a line's bar on a day** (any slice), or a line summary card → the **Line plan opens as a panel docked directly above the calendar**, below the line summary cards. It's part of the page flow, not floating, so it never covers any day. Title: "Line N · X planned", a ✕ to close. On phone it's the same docked panel, full width. Scrolling must NOT close it.
- If a bar slice was tapped, that shipment is focused (highlighted on the calendar, others dimmed) and its row in the panel is highlighted. A single-shipment bar focuses its one shipment.
- Tapping a shipment row in the panel focuses that shipment. The panel stays open, since it no longer covers anything. Tapping the focused row again unfocuses it.
- No automatic scroll to the work list. Each panel row gets a small "Show in list" link that does the existing jump + flash. The ✎ edit button stays.
- Tapping a bar on a different line or day while the panel is open switches the panel to that line and focuses the tapped shipment.
- Esc / the ✕ on the panel closes the panel. Esc / the "Focused: name ✕" chip clears focus. The panel's ✕ also clears focus.
- Clicking idle / out-of-work / empty day / days-off still works as before.

## Step 3 — Verify in the browser again
Repeat every Step 1 click at both sizes and confirm the new behavior. Save after-screenshots to docs/screens/after-*.png. Include at least: desktop after tapping a multi-shipment bar, and phone after the same tap. Update/add jsdom tests in tests/linehours-ui.test.ts for the behavior above. Fix any existing tests that asserted the old floating popup or the auto-jump; that's intended. All other tests must pass unchanged.

## Hard constraints
- View-only: no changes to lib/linehours.ts math, lib/db.ts, schema, or anything writing line_hours_items (a sheet sync writes it every 5 min). Other tabs untouched.
- Branch `fix/lh-line-click`; commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Push, open a **draft** PR to main. The body is plain English: what was broken, what changed, test results and the screenshot file list. End it with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`. Never push main, merge or force-push. No secrets/.env. Commit the screenshots; don't commit Playwright browser binaries.
- `npm test` and `npm run build` pass. Print the PR URL last, and above it a short report of what you saw in Step 1 (the actual cause).
