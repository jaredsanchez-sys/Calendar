# TASK — Line Hours: CONFIRMED vs TENTATIVE incoming POs (view-only)

Base: main b5c8ca2 (#19 merged). Full owner request with real-title examples: `docs/PO_CONFIRMED_REQUEST.md`. Read ALL of it. It is the behavior spec; this file adds engineering constraints and decisions.

## Engineering
1. **New pure module `lib/poconfirm.ts`** (no DOM, no Supabase):
   - `normPo(s)`: lowercase, strip spaces/punctuation.
   - `extractPoNumbers(title)`: handles "SF 834,712,871", ranges "SF 883-901" (every number in the range, inclusive; sanity cap e.g. range ≤ 200), and single numbers. Don't mistake times ("10 AM", "8am", "(ETA 6am )") or dates for PO numbers. Also return the leading brand token.
   - `parseTitleTime(title)`: returns {h,m} or null. Handles every real title in the request ("- 9 AM", "- 11AM", "-10 AM", "8am", "(8AM)", "(ETA 6am )", "8 am", double spaces). "TBA" / "time tba" in any case → null.
   - `matchEvent(item, events)`: read both `ship` and `po` on events. Only `inbound` / `ib_tent` events count. Match on the PO number. Brand only breaks ties: alias-aware (HS ↔ Heartbeat), compared case-insensitively by prefix. If there are several matches, take the LATEST event date.
   - `poStatus(item, events, now)` → `{status: 'confirmed'|'confirmed_tba'|'tentative', event?, effectiveArrival: Date|null, dateMismatch?: string}`, per the request's STATUS RULES. Times are in America/Los_Angeles (reuse LH.laTime). Scrape/Current → confirmed. PO with no match → tentative.
2. **Effective arrival feeds the schedule at render time.** Pass a view copy of the item with the effective date into the existing scheduling functions. Do NOT change lib/linehours.ts math and do NOT write anything to line_hours_items or events. The calendar-event code paths are read-only, and you read events from the state the app already loads.
3. **Visual (desktop only):**
   - Bars: on-floor stays solid. Confirmed incoming = solid at a lighter shade of the line color, plus a small ✓. Tentative incoming = dashed outline, light tint and a small "TENT" tag. It must stay visually distinct from the #19 focus fade and the unconfirmed stripe. Update the legend.
   - Line cards and day columns: "L2 9.6h ✓ + 4.0h tent", with confirmed first. Floor/Scrape/Current count as confirmed.
   - Incoming work-list rows get a status pill: "Confirmed · Wed 12/09 11:00" / "Confirmed · time TBA" / "Tentative". Add a link to the calendar event, which switches to the Calendar tab and opens that event using the existing open-event function, or "no calendar event". Add the "calendar says 12/04" mismatch note.
   - The bar tooltip includes the status.
4. **Tests** in `tests/poconfirm.test.ts`:
   - every real title in the request (time parse + PO extraction)
   - comma lists, ranges and TBA
   - case/space/punctuation-insensitive match
   - the HS 906 ↔ "Heartbeat 906 -10 AM" brand tie-break
   - latest-event-wins
   - the full status table, including confirmed_tba keeping the item's time and the mismatch flag
   - Scrape/Current confirmed
   - Add jsdom UI tests for the pill and the split totals.
5. **Real-browser check (required):** extend scripts/verify-linehours-ui.mjs, which keeps all Supabase calls stubbed and never touches the real DB.
   - Seed fixtures covering one confirmed+time, one confirmed TBA, one tentative, one with no event, and one brand-alias match.
   - Launch with the installed Chrome: `executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'`, headless, 1440x900.
   - You're non-interactive: NEVER background a command and then wait. Start the dev server with `&`, poll with curl in the foreground, run the script, then kill the server.
   - Save docs/screens/po-status-*.png (calendar + work list).

## Constraints
- No schema, no DB writes, no edits to calendar-event write paths. Other tabs keep behaving the same.
- Branch `feat/lh-po-confirmed`. Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Push, then open a **draft** PR to main with a plain-English body containing:
  - what it does
  - the matching rules
  - a "Decisions a reasonable person could disagree with" section
  - test results
  - the screenshot list
  - End the body with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
- Never push main, merge or force-push. No .env or secrets.
- `npm test` + `npm run build` must pass. Print the PR URL last.
