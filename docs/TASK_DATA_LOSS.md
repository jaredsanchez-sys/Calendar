# TASK — ARC Ops Data-Loss Bug Hunt & Fail-Safes

## Owner
Jared. Bug reports come from real production use.

## Symptom (what Jared sees)

Data clears intermittently. The exact failure mode varies:
- **Mode A:** Only old events vanish; recent events stay.
- **Mode B:** Events stay but **all posted hours** (across lines 1/2/3) disappear.
- Snapshots are *supposed* to be a safety net but **don't work 100%**. Jared has to keep a recent manual JSON export or risk losing everything.

This has been happening over multiple sessions. It is not theoretical.

## Goal

1. **Diagnose** the root cause(s) — there may be more than one.
2. **Fix** the bugs **without changing application logic**. The prototype's behavior (calendar, posted hours, completed ARCs, scheduling, bid marker, rename migration, pallet/truck links) is the contract — do not alter it. You are fixing **persistence / state-management** bugs, not behavior bugs.
3. **Optimize** the persistence layer (`lib/db.ts`, the save/load paths in `lib/prototype.ts`, `lib/prototype-body.ts`) for correctness and performance — **without changing what the app does**.
4. **Add fail-safes** so that even if a future bug is introduced, the user cannot lose data without warning.

## Inputs (read these first)

- `lib/db.ts` (~26 KB) — Supabase persistence layer. Load/save for events, manualInbound, posted, completed, arcPallets, queue, dock.
- `lib/prototype.ts` (~88 KB) — main app logic; calls db.ts for persistence.
- `lib/prototype-body.ts` (~15 KB) — body/render code.
- `lib/projection.ts`, `lib/schedule.ts`, `lib/pallet.ts` — supporting modules.
- `app/page.tsx`, `app/layout.tsx` — Next.js mount.
- `supabase/` — schema definitions.
- `reference/seed-data.json` — known-good data shape.
- `tests/` — existing vitest specs.

## Suspect surface (where to look hardest)

Likely root-cause zones, ranked by Xeno's prior on the symptoms:

1. **Race between concurrent writes.** Multiple `saveState()` (or whatever the equivalent is) calls that read-modify-write the same Supabase rows can clobber each other. Posted hours are the most write-heavy collection — losing **all** of them looks like a full-table replace with a stale local snapshot, or a delete-then-insert that lost the insert.
2. **Optimistic local update colliding with a remote refresh.** If the app refreshes from Supabase mid-edit and overwrites in-memory state, an in-flight write can land *after* the refresh and write back stale data — or the refresh can clear posted hours that haven't been persisted yet.
3. **Delete-then-insert pattern with no transaction.** If posted/completed/events are saved by "delete all rows where X, then insert current state", a crash, network blip, or RLS hiccup between the delete and the insert leaves the table empty.
4. **Stale `events.id` / `posted.id` collisions.** IDs derived from `Date.now()` can collide; collision handling might delete the previous row.
5. **Snapshot logic that doesn't actually snapshot before destructive ops.** The "snapshot" feature must run *before* any state-clearing path. If it runs after, or runs on the post-mutation state, it's useless.
6. **Snapshot storage in the same Supabase table or local-only.** If snapshots live in localStorage on one device, they're inaccessible from another device — and useless after a browser clear.

These are hypotheses to test, not conclusions. Verify before fixing.

## What to deliver

### Phase 1 — Investigation (mandatory, do this before any code change)

Write `docs/DATA_LOSS_FINDINGS.md` containing:
- A short map of every code path that mutates server state (Supabase) or in-memory state that is later persisted.
- A short map of every code path that READS from Supabase and overwrites in-memory state.
- Each identified bug, with:
  - File + line numbers
  - Why it can cause Mode A or Mode B
  - Severity (Critical / High / Medium)
  - Proposed fix (one paragraph max)
- Anything that smells but you couldn't prove — list it under "Suspicious, unverified" with reasoning.

### Phase 2 — Fixes (after Phase 1)

Apply the fixes. For each fix:
- Keep behavior identical. No new UI, no new fields, no logic changes.
- Prefer minimal, surgical edits over rewrites.
- Add a one-line comment at the change site: `// fix: <one-sentence reason>`.

### Phase 3 — Fail-safes (required, even if Phase 2 looks complete)

Add these belt-and-suspenders protections:

1. **Pre-destructive snapshot.** Before any code path that could clear posted hours, events, or completed — automatically write a snapshot row to a new Supabase table `state_snapshots` (jsonb column holding the full pre-mutation state, plus timestamp and a short reason string). Cap retention to last 50 snapshots; auto-prune older.
2. **Confirm-on-clear UI guard** — only if a clear/reset UI path exists. Don't invent one if it doesn't.
3. **Write integrity check.** After every save to a `posted` or `events` write path, verify the post-save row count matches the in-memory length. If it doesn't, log a console error AND write a `state_snapshots` row tagged `integrity_mismatch`.
4. **Daily auto-export.** On first load of each calendar day (per browser), write the full state JSON to a new Supabase table `daily_exports` (jsonb + date + device-id). Cap at 30 days. This is the "last known good per day" Jared can recover from without a manual export.
5. **Manual restore script** at `scripts/restore-snapshot.ts` — given a snapshot id (or "latest" / "date YYYY-MM-DD"), restores state by writing the snapshot's JSON back to live tables. Print a dry-run diff first; require `--apply` to actually write.

### Phase 4 — Verification (mandatory)

- Add vitest specs in `tests/` that exercise each fixed bug + each fail-safe. Real tests, not assertions-of-existence.
- Run `npm run test` (or whatever the existing test command is — check `package.json`). All tests pass before commit.
- Run `npm run build` to verify the Next.js app still compiles.
- Hand-verify by reading the diff before commit.

### Phase 5 — Commit and push

- Commit message: `Fix data-loss bugs + add snapshot/export fail-safes`
- Body lists each bug fixed + each fail-safe added.
- Push to origin.

## Hard rules

- **DO NOT change application logic.** If you find yourself "improving" how posted hours are calculated, how completed ARCs aggregate, how the scheduler works — STOP. That's not this task.
- **DO NOT delete the prototype's `let` module bindings or the existing state shape.** Fail-safes wrap around the existing model; they don't replace it.
- **DO NOT add a CSS framework, state-management library, or new dependency** unless one is genuinely required for a fail-safe (and explain why in the commit body).
- **DO NOT skip Phase 1.** Findings file first.
- **DO NOT remove existing tests.** Only add.

## Stop and ask (escalate to owner) if

- A fix would require changing the public data shape (event/posted/completed schemas as the app understands them).
- A fix would require breaking the "anyone with URL can read/write" model.
- You discover the data loss is caused by a Supabase config issue (e.g., RLS, replication, free-tier eviction) rather than app code.
- Snapshot table or daily_exports table would push storage past a Supabase free-tier limit.

Use the `mcp__hive-tools__EscalateToOwner` channel; the agent who launched this task (Xeno) will route to Jared.

## Budget

Up to 90 minutes. Investigation may run long — that's fine. Don't rush Phase 1.
