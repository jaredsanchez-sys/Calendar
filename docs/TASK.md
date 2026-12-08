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

---

# PART 2 (do after Part 1, same branch, same PR)


Builds on top of the line-click fix (docked line plan panel, no auto-jump). Read lib/prototype.ts Line Hours section (lhSegOverlay, the busy-bar renderer, lhBar, focus chip) and app/globals.css (.lhb*, .lh-seg*, .lh-off*) first.

## Owner feedback (Jared, live, focused on EA 919, week 12/14–12/18)
"Improve the formatting, it looks very sloppy in the focus view."

## Build (all in focus mode only; unfocused view must look exactly as it does now)
1. **Labels never clip.** Focused slices show hours only ("8.0h"), never the name. The name lives only in the "Focused: <name> ✕" chip and the tooltip. After render, measure each label in the browser (if scrollWidth > clientWidth, remove the text). Never use percent-width cutoffs. Re-measure on resize.
2. **One style.** Every focused slice is solid line color at full opacity, with no border/outline box, white non-italic label of the same weight everywhere. Incoming vs on-floor: incoming gets a subtle diagonal hatch over the solid fill, not an outline. Unconfirmed keeps its existing stripe, drawn over solid.
3. **No slivers or empty boxes.** Focused slices get a minimum visible width (~4px) with no label and no border.
4. **Everything else goes quiet.** Non-focused bars, idle/out-of-work blocks and days-off fade to ~15% opacity, with ALL their text hidden ("8.0h", "idle", "out of work", days-off labels). Days with no focused work on any line fade as a whole (day header stays readable).
5. **Nothing moves.** Bar height, border radius, vertical position and left/width stay identical between focused and unfocused. No layout shift when focus turns on or off.

## Verify in a real browser (required)
Playwright Chromium (~/Library/Caches/ms-playwright/chromium-1148, use npx/devDependency, no global installs). Run dev with stubbed/fake data, NEVER writing the real DB. Seed a shipment that spans several days and lines, including a narrow slice (<0.3h) and a partial slice sharing a bar. Screenshot focused and unfocused at 1440x900 and 390x844 → docs/screens/focus-style-*.png. In the test, assert that no focused label has scrollWidth > clientWidth, and that bar bounding boxes are identical focused vs unfocused. Add jsdom tests for: hours-only labels, non-focused text hidden, single style class. Existing tests that asserted "name · hours" labels may be updated.

## Hard constraints
- View-only: no lib/linehours.ts math, lib/db.ts, schema, or line_hours_items writes. Other tabs untouched.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Push the current branch. No main pushes, merges or force-pushes. Open ONE draft PR covering Part 1 + Part 2, with sections "Line click fix" and "Focus view formatting" and a screenshot list, with the body still ending in `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
- `npm test` and `npm run build` pass. Print the PR URL last.

NOTE: a previous run of this task exited after only adding playwright-core to package.json (left uncommitted). Continue from there; keep that devDependency if you use it.

---

# RESUME NOTE (third run — read first)
The previous run did most of Parts 1+2 (uncommitted changes in the working tree: 158 tests pass, build compiles) and wrote `.scratch-lh-verify.mjs`. It then **exited** because it started a Chromium download in the background and "paused to wait for a notification". You are running non-interactively: **nothing can wake you. Never background a command and wait; run everything in the foreground.**
- Do NOT download any browser. Launch Playwright with the installed Google Chrome: `chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true })`.
- Start the dev server so the script can reach it, e.g. `npm run dev -- -p 3001 > /tmp/lh-dev.log 2>&1 &`, poll with `curl` until it's up, run the script in the foreground, then kill the server.
- Review the uncommitted diff, finish anything in Parts 1+2 that's missing, run the browser verification, and save the screenshots in docs/screens/. Then commit (don't commit `.scratch-lh-verify.mjs`; delete it or move it under scripts/ as a documented dev-only tool with no real-DB access), push, and open the ONE draft PR. Print the PR URL last.
