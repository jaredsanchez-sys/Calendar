# TASK: Line Hours "Hold until" (branch feat/lh-hold-until, off f7af47f)

Implement docs/HOLD_UNTIL_REQUEST.md in full: every item under "What changes" and every test. Read it first.

## Builder rules
- Pure scheduling logic goes in lib/linehours.ts with ONE helper (for example `workableTime(item, ...)` = max(readyTime, snapToWorking(hold_until))). Route scheduleLane, lineSummary and the Workable label through it.
- DB: add `db.updateLineHoursItemHold(id, holdUntil, holdReason, updatedBy, updatedAt)` that does `.update({hold_until, hold_reason, updated_by, updated_at}).eq('id', id)`. The hold UI must use it, never lhSaveItem/upsert. On error PGRST204/42703 (missing column), mark hold unsupported, disable the hold inputs and show the hint "run supabase/09_hold_until.sql". The normal upsert must strip hold_until/hold_reason when the columns are missing (same pattern as po_status).
- Tests must assert exact PATCH payload keys:
  - the hold save sends exactly hold_until, hold_reason, updated_by, updated_at
  - the event write-through sends exactly date, updated_by, updated_at
- Don't change po_status, effectiveArrival, the poStatus rules or sync behaviour.
- Desktop only.
- Real-browser check: extend scripts/verify-linehours-ui.mjs (it stubs Supabase and uses the installed Chrome via Playwright). Set a hold on a confirmed PO row and screenshot the "Held · until …" tag, the Workable label and the burn-down bar start. Also screenshot the greyed "hold passed" state. Save the screenshots to docs/screens/.
- Never start a command in the background and then wait on it. Run tests and builds in the foreground.
- `pnpm test` and `pnpm build` must both pass.
- Commit, then push branch feat/lh-hold-until. Open a DRAFT PR titled "Line Hours: Hold until date (workable ≠ arrival)". Don't merge.
- In the PR body, say that 09_hold_until.sql must be run (and that 08 is still pending).
