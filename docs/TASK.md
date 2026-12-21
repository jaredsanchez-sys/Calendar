# TASK: Line Hours — archive cleared shipments (never lose a row)

You're on `feature/lh-archive`, cut from main bec134f. When done: commit (include docs/LH_ARCHIVE_SPEC.md), push, open a PR with `gh pr create`. Do NOT merge. Do NOT push to main. Do not touch the `feature/tpl-inbound` branch.

**The full approved spec is `docs/LH_ARCHIVE_SPEC.md`. Read it first; it wins wherever this file differs.**

## Build
1. **Migration `supabase/13_lh_archive.sql`**: number 12 is reserved for tpl_inbound on another branch, so don't create 12.
   - Make it idempotent and match the style of 04–11: `create table if not exists`, `create or replace function`, `drop trigger if exists` then create.
   - Create the `line_hours_archive` table with the columns from the spec, plus `restored_at timestamptz` (null until restored).
   - Add a `before delete on line_hours_items for each row` trigger that inserts the full row: `row_json = to_jsonb(old)`, `pos` parsed in SQL (best effort), and `cleared_by` from `old.updated_by` if that column exists (check schema). It must `return old`.
   - Add the indexes and the same RLS/grant pattern as the other LH tables.
   - Optional nice-to-have: import from `snapshots` only if it's cheap and safe; otherwise skip it and say so in the PR.
2. **PO parse in JS too** (`lib/linehours.ts` or a small new module), for display and search. It must agree with the SQL version on the test cases:
   - "Pearl (Illy 923)" → [923]
   - "Scrape 12.21" → []
   - plus a note like "POs 941, 942".
3. **Data layer** in `lib/db.ts`:
   - `listLineHoursArchive()`, read-only.
   - `restoreLineHoursArchive(archiveId)`:
     - Insert into line_hours_items using the same id, or a new id if that one is taken.
     - Then do a targeted `.update({restored_at})` on the archive row.
   - No deletes on the archive, anywhere.
4. **UI**, Line Hours tab only:
   - Add an Archive toggle next to the work list header. The list is newest first and has the spec's columns.
   - Add a search box matching name, note and PO.
   - Add Restore and Copy note actions.
   - Show restored rows with "restored <date>".
   - Change the clear confirm text to exactly "Clear this shipment? It moves to Archive." on every clear path. Clearing behaviour is otherwise unchanged.
   - If the archive table is missing or empty, show an empty state, not an error.
   - **Zero writes on page load or when opening the Archive.**

## Verify
- `pnpm test` must pass; it's currently ~294 tests. Add tests for:
  - each UI clear path calls the delete and shows the new confirm text
  - PO parse cases
  - restore round trip, covering both the id-free and id-taken cases, with the exact write payload keys
  - archive search
  - 0 writes on load and on opening the archive
- **Trigger test against real Postgres semantics.** Add `@electric-sql/pglite` as a devDependency (no global or system installs). Run `04_line_hours.sql` through `13_lh_archive.sql` in order. Then raw-SQL delete a row, assert the archive row exists with matching name/note/hours/row_json/pos, and assert `return old` really deleted the item.
  - If pglite can't run the earlier migrations as written (for example the Supabase-specific roles), stub those roles in the test setup. Don't edit old migrations.
- `pnpm build`.
- Playwright in Chrome (channel 'chrome') on local dev with stubbed data, all writes intercepted:
  - clear a row and check the confirm text
  - open Archive and search by PO
  - Restore and check the payloads
  - assert 0 writes on load
  - save screenshots to `docs/screenshots/lh-archive/`
- In the PR body: a short summary, the test count, and the screenshots list.

## Boundaries
- Desktop only. No secrets or .env in commits.
- Don't change scheduling math, other tabs, or existing migrations.
