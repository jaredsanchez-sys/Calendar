# TASK — PR #20 add-on: "arrival unknown" rule + manual Arrival status override

Branch: feat/lh-po-confirmed (draft PR #20, unmerged). Builds on lib/poconfirm.ts, the lhPoStatus code in lib/prototype.ts, and the line_hours_items code in lib/db.ts (~line 730-850). Read those first.

## Why (owner, Jared)
"HS 906, we received it and I uploaded half of it, but now the other half is waiting, which is why I put it with unknown arrival." Right now an old inbound calendar event (Heartbeat 906, 12/04 10 AM) overrides the blank date he set on purpose, so the item shows CONFIRMED · Fri 12/4.

## Build
1. **Rule fix (pure, in lib/poconfirm.ts poStatus):** if the item has NO date (arrival unknown), the calendar never confirms it and never gives it a date or time. Status = tentative, labeled "Arrival unknown". Hours count as tent. You may still show the matched event link, but no date-mismatch note.
2. **Manual override:** new item field `po_status`: null = Auto (calendar, plus rule 1), 'confirmed', or 'tentative'.
   - The manual value always beats the calendar AND rule 1.
   - Manual confirmed: effective arrival = the item's own date/time. If there's no date, show "Confirmed · manual".
   - Edit dialog: an "Arrival status" select with Auto (from calendar) / Confirmed / Tentative.
   - Pill shows it's manual: "CONFIRMED · manual ✋" / "TENTATIVE · manual ✋", with a small one-click "↺ auto" button next to it that sets it back to null and saves.
   - Bars and line-card split follow the overridden status.
3. **Migration:** add `supabase/08_po_status.sql` (05 is already taken, so use the next free number). It must be idempotent:
   `alter table public.line_hours_items add column if not exists po_status text check (po_status in ('confirmed','tentative'));` plus `notify pgrst, 'reload schema';`. The app NEVER runs it, and you must not run it either. Jared runs it in the SQL editor.
4. **Works before the column exists (critical):**
   - Loading: if rows have no po_status key, treat them as Auto.
   - Saving (lib/db.ts upsert): include po_status. If Supabase errors because the column is missing (PGRST204 / "po_status" column not found / 42703), retry the same save once WITHOUT po_status, remember the column is missing for this session, and don't crash. Other field edits must still save.
   - When the column is missing: the dialog shows the select disabled, with the hint "Run supabase/08_po_status.sql to enable". Detect missing as: the loaded rows lack the key, OR a save fails as above. If there are no rows, assume present.
   - Unrelated edits must never null an existing po_status: carry the item's current value through every save path (edit dialog, reorder, inline edits, etc.).
5. **Nit from main:** Scrape and Current rows must NOT show "no calendar event" under their Confirmed pill. Hide the link text for those types.

## Tests (Vitest)
- No-date item + inbound-with-time event → tentative / Arrival unknown, no effective date.
- po_status 'confirmed' on an ib_tent match → confirmed (manual).
- po_status 'tentative' on an inbound+time match → tentative (manual).
- Missing column: the save retries without po_status and succeeds (mock sb). Rows lacking the key → Auto, and the control is disabled with the hint.
- An unrelated edit preserves an existing po_status in the saved row.
- Scrape row has no "no calendar event" text.
Existing 200 tests stay green.

## Browser check (required)
Run `npm run build && npx next start -p 3001` in the FOREGROUND-safe way: start it, wait with a curl loop, run `node scripts/verify-linehours-ui.mjs`, then kill it. Extend that script (it stubs Supabase and must NEVER hit the real DB) with:
- an undated item matching an inbound event, shown as tentative / Arrival unknown
- one manual-override item, showing the ✋ pill and the dialog select
Use installed Chrome (`/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`); never download Chromium. Save docs/screens/po-status-unknown.png and po-status-manual.png. Desktop only.

## Hard rules
- NEVER background a command and wait for it. Everything runs in the foreground.
- No DB writes against real Supabase, no running SQL, no .env changes. lib/linehours.ts math is untouched. Calendar event code is read-only.
- `npm test` and `npm run build` must pass.
- Commit with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` and push feat/lh-po-confirmed. No main push, merge or force-push.
- Append an "Arrival unknown + manual override" section to PR #20's body (`gh pr edit 20 --body-file`). The body must still end with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
