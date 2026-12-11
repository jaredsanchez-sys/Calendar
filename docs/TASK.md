# TASK: Find and stop the write to `events` on page load (branch fix/events-write-on-load)

## Problem
Main opened arc-ops.vercel.app in a headless browser with every write blocked. On page load the app sent a **POST to /rest/v1/events**, and we don't know what it was. A page load should never write. Here's what makes it risky:
- lib/db.ts `writeAll` wipes `events` (`delete().neq('id',-1)`) and then re-inserts it. If a stale client calls it, we lose data.
- `upsertEvents` / `upsertEvent` are upserts of the full row.

## Do
1. Use the existing Playwright setup (installed Chrome; see scripts/verify-linehours-ui.mjs for how Supabase gets stubbed). Load the app with realistic stub data and log every non-GET request to Supabase, along with a JS stack trace for each one. Wrap fetch with `new Error().stack`. Find the exact code path behind the POST to events on load.
2. Check whether anything else writes on load: DELETEs, POSTs to other tables, and line_hours_items.
3. If the write is unintended (a migration, seed, normalise or save-on-boot path), stop it from running on load. Keep any legitimate one-time data migration only if the data actually needs it: guard it so it only writes rows that really changed, and only the fields that changed. Never use writeAll for it.
4. Add a test that asserts zero writes happen on a normal page load. If the stub harness makes that hard, do it in the Playwright script and assert there.
5. `pnpm test` and `pnpm build` must pass.
6. Never start a command in the background and wait on it.
7. Commit, push, and open a DRAFT PR titled "Stop writing to events on page load". The PR body must explain in plain English what was writing, what it wrote, and whether it could have damaged data. If you find the load-time write is actually intended and safe, don't change the code. Write up the findings in the PR body anyway (the PR can contain just the test), and say so clearly.
