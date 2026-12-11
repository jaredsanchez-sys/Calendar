# TASK: Migrations through GitHub (branch chore/db-migrate-action, off f7af47f)

Jared's rule (12/11): no manual edits in Supabase, SQL editor included. Every schema change has to ship through GitHub.

## Build
1. **`.github/workflows/db-migrate.yml`**
   - Triggers: `push` to `main` with `paths: supabase/**`, plus `workflow_dispatch`.
   - Concurrency group `db-migrate`, with cancel-in-progress set to false.
   - Install the postgres client (`sudo apt-get install -y postgresql-client` on ubuntu-latest is fine; that's the CI runner, not this machine).
   - Run `scripts/db-migrate.sh` with `SUPABASE_DB_URL` taken from the repo secret.
   - If the secret is missing, fail with a clear message.
2. **`scripts/db-migrate.sh`** (bash, `set -euo pipefail`, `psql -v ON_ERROR_STOP=1`):
   - Create `public.schema_migrations(filename text primary key, applied_at timestamptz not null default now())` if it doesn't exist.
   - **Bootstrap:** insert `02_…` through `07_…` (the exact filenames in supabase/) as already applied, using `on conflict do nothing`. Do NOT run them. They're already live, and 07 contains a data update.
   - Go through `supabase/[0-9][0-9]_*.sql` in sorted order. For each file not in schema_migrations, run it with `psql --single-transaction` together with the tracking insert. Do that by building a temp file: the file's contents, then `insert into public.schema_migrations(filename) values ('<name>');`.
   - Any error must fail the job loudly.
   - Print the applied and skipped files.
   - `schema.sql` is NOT a numbered migration. Ignore it.
3. **Idempotency:** 08 already uses `if not exists`. Keep it that way.
4. **Docs:**
   - Add a short "Database changes" section to README: changes only ship as new `supabase/NN_name.sql` files merged to main, and the Action applies them. No manual SQL editor edits.
   - Remove any "run in the SQL editor" wording anywhere in the repo, including docs, code hints and UI strings. The UI hint for the missing po_status column should say something like "waiting for database update (08) — deploys automatically on merge".
5. **Test locally:** run `bash -n scripts/db-migrate.sh`. If `actionlint` or a YAML parser is available, check the YAML with it (`node -e` with the `yaml` package is fine if it's already in node_modules). Don't install anything system-wide. `pnpm test` and `pnpm build` must pass.
6. Never start a command in the background and wait on it.
7. Commit, push branch `chore/db-migrate-action`, and open a DRAFT PR titled "Database changes ship through GitHub (auto-migrate)". Don't merge.
8. **PR body:**
   - A plain-English one-time setup for Jared:
     1. In Supabase, open the project, click Connect, and copy the "Session pooler" connection string. That's read-only, not an edit.
     2. In GitHub, go to the Calendar repo → Settings → Secrets and variables → Actions → New repository secret. Name it `SUPABASE_DB_URL`, paste the string, and swap in the real password.
     3. If he doesn't know the DB password, resetting it in Supabase (Database settings) is the one dashboard step that can't be avoided.
   - Note that on merge, the Action applies 08 automatically.
