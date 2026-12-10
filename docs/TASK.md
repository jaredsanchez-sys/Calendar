# TASK — Fix PR #22 write-through: targeted date-only write + restore mismatch pill

PR #22 (calendar event date → Line Hours incoming date) is ALREADY MERGED to main. You are on branch fix/lh-date-sync-targeted, off origin/main. main's headless review found two issues.

## 1. Blocker: the write-through must write ONLY date, updated_by, updated_at
`lhHandleEventDateWriteThrough` (lib/prototype.ts ~1495) calls `lhSaveItem(item)`, and that upserts the WHOLE row from the browser's copy (l1-l4, done_*, note, name, sort_order, po_status). If the tab is stale, this writes old hours back over main's sheet sync, and the sync then treats them as a manual override, so they never get corrected.
- Add to lib/db.ts: `export async function updateLineHoursItemDate(id: string, date: string|null, updatedBy: string, updatedAt: string): Promise<void>` doing `sb.from('line_hours_items').update({ date, updated_by: updatedBy, updated_at: updatedAt }).eq('id', id)`. Throw via reportWriteFailure on error, and call mirrorLocalBackupHint on success, the same as its siblings. Check the real column names in lineHoursItemToRow.
- In lhHandleEventDateWriteThrough, still update the in-memory item (date, updatedBy, updatedAt) so the UI re-renders, but persist with `db.updateLineHoursItemDate(...)` instead of lhSaveItem. Handle errors the same way lhSaveItem does (the save-failed banner etc.). Read lhSaveItem first to mirror it.
- Update the mocked db in tests/linehours-ui.test.ts. Change the write-through UI tests (~lines 960-1020) to assert `updateLineHoursItemDate` was called with (id, newDate, 'Calendar', <iso>), and that `upsertLineHoursItem` was NOT called by the write-through.
- Add a unit test in tests/ for updateLineHoursItemDate with a mocked supabase client. The update payload keys must be exactly ['date','updated_by','updated_at'], plus `.eq('id', id)`.
- scripts/verify-linehours-ui.mjs: change the write-through assertion so the stubbed PATCH to line_hours_items has a body whose keys are EXACTLY date, updated_by and updated_at, for both the edit-form save and drag/drop. No POST/upsert of the full row may happen during the write-through.

## 2. Remove the `updatedBy !== 'Calendar'` guard on dateMismatch
In lib/poconfirm.ts (~line 208-211), the mismatch pill should show whenever the dates differ, as it did before PR #22. Remove that guard and its comment, and update or remove the test in tests/poconfirm.test.ts (~237) and any UI test asserting the hidden-when-Calendar behavior. The new expectation: the pill shows when dates differ, even if updatedBy is Calendar. Keep the `updatedBy` Pick type change if it's harmless; otherwise revert it.

## Verify
- `npm test` and `npm run build` must pass.
- `npm run build`, start `npx next start -p 3001` and wait with a curl loop, run `node scripts/verify-linehours-ui.mjs`, then kill the server. It stubs Supabase and NEVER hits the real DB. Use installed Chrome (`/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`).
- NEVER background a command and wait for it.

## Hard rules
- No schema change, no SQL, no real-DB access, no .env changes. lib/linehours.ts math is untouched.
- Commit with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` and push the branch. Open a DRAFT PR to main titled "Line Hours: calendar write-through writes only the date (fix for #22)". The body must explain both fixes and end with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
- No merge, no push to main, no force-push. Print the PR URL last.
