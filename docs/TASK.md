# TASK — Line Hours tab (ARC Ops)

Canonical spec: `docs/LINE_HOURS_SPEC.md` (copied into this repo). Read ALL of it before writing code. This file adds engineering constraints; where they conflict, the spec wins on behavior, this file wins on process.

## Process (hard rules)
- Work on branch `feat/line-hours` (create from current `main`, 7bfc863). Never commit to or push `main`. Never force-push. Never merge.
- Commit in logical steps, push the branch, then open a **draft** PR against `main` with `gh pr create --draft`. PR body: what it does in plain English, how to run the migration, test results, and a "Decisions a reasonable person could disagree with" section. End PR body with:
  `🤖 Generated with [Claude Code](https://claude.com/claude-code)`
- End every commit message with: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
- Do NOT run `supabase/04_line_hours.sql` against any database. Do NOT touch `.env*`, Vercel settings, or prod data. No secrets in commits.
- Do NOT change existing tabs, tables, or the Posted Hours → 7-day pallet projection path. Existing tests must still pass unchanged.

## Engineering constraints
1. **Pure scheduling module** `lib/linehours.ts` (no DOM, no Supabase) — this is where the logic and tests live:
   - `addWorkingMinutes(start: Date, minutes: number): Date` built on `SCHEDULE` + `advanceWithinDay` from `lib/schedule.ts`. Do NOT copy or alter the schedule; import it. If start is outside a shift (after hours / weekend / in a break), begin at the next working minute. When a buffer ends exactly at a shift end, the next buffer must roll to the next shift start (see example 1).
   - `readyTime(item)` per spec §5 (PO = +6h, +2h, +1h working; Scrape = +2h, +1h; Current = now).
   - `scheduleLane(items, line, now)` per spec §6–7 → ordered segments `{kind: 'work'|'unconfirmed'|'gap', itemId?, start, end, hours}`. Priority only breaks ties among items ready when the line frees; never preempts. Current work burns down by working time since its `updated_at`; when remaining hits 0 and not Done, emit an `unconfirmed` segment (pick a sensible display length, e.g. until the next item can start or end of the visible week — document the choice) and no gap before it.
   - Line summary: queued hours, runway (workable-now hours), first gap (start + length).
   - Times are warehouse local time. The server/Vercel runs UTC — make sure ready times and "now" are computed in the warehouse timezone the existing code already uses (check how `calcFinish`/the prototype handle it and stay consistent; document it).
2. **Tests** `tests/linehours.test.ts` (Vitest), must include exactly the four worked examples from spec §5 as named tests:
   - PO Thu 7:00 → workable Fri 8:00 AM
   - Scrape Tue 7:00 → workable Tue 10:10 AM
   - PO Fri 9:00 → workable Mon 1:00 PM
   - PO Thu 5:00 PM (after hours) → buffer starts Fri 7:00
   Plus: first-ready ordering, priority tie-break without interruption, gap, not-confirmed burn-down (12h typed 7:00 → ~5.8h at 2:00 PM), Friday short day, weekend skip, per-line Done.
3. **Data**: `supabase/04_line_hours.sql` creating `line_hours_items` and `line_hours_people` (seed the 9 names from spec §4), RLS/policies matching the pattern used in 02/03. Per-row upsert + 10s poll, following the existing surgical-write pattern in `lib/db.ts` (add new functions; don't alter existing ones' behavior). If the tables don't exist yet (Preview before Jared runs the SQL), the tab must show a clear "run 04_line_hours.sql" message instead of crashing or touching other tabs.
4. **UI**: new "Line Hours" tab alongside existing ones, following however tabs are currently built (`lib/prototype.ts` / `prototype-body.ts`). Work-item table (spec §4, "Workable: …" live, "Updated 7:00 AM by Crystal", stale marker) + week calendar (spec §8: Mon–Fri, hour ticks, grey breaks, 4 lanes, colorblind-safe L1 blue / L2 orange / L3 green / L4 purple, light = current, full = incoming, striped = not confirmed, red-outline "GAP 3.5h", now line, ◀ ▶ This week, hover details, per-line summary).
5. Run `npm test` and `npm run build`; both must pass before opening the PR. Put the test summary in the PR body.
6. Add a short section to `docs/DEPLOY_NOTES.md` for this release (migration step, rollback = revert merge; tables are new).

## Done =
Branch pushed, draft PR open, tests + build green, PR body complete. Print the PR URL as the last line of output.

## ADDENDUM (from Main, 12/03) — binding decisions, override anything above
1. **"Not confirmed" striped segment length:** from the moment the estimate runs out up to NOW only (the line is assumed still on it). Everything queued behind it on that line starts no earlier than now. Nothing is projected for it past now. No gap before or inside it.
2. **Timezone:** all times (ready times, "now", burn-down, week boundaries, display) in **America/Los_Angeles**. Never use server UTC. Tests must pin the timezone explicitly.
