#!/usr/bin/env bash
# Applies supabase/NN_*.sql migrations that haven't been applied yet, tracked in
# public.schema_migrations. Run by .github/workflows/db-migrate.yml on every push to
# main that touches supabase/** — this is the only sanctioned way schema changes reach
# the database. No manual SQL editor edits.
set -euo pipefail

: "${SUPABASE_DB_URL:?SUPABASE_DB_URL is not set — add it as a repo secret before running this}"

# GitHub runners have no IPv6, so Supabase's direct host (db.<ref>.supabase.co, IPv6-only)
# is unreachable. If the secret holds the direct-connection string, rewrite it to the
# session pooler for this project (aws-1-us-west-2, confirmed 12/11): user postgres -> postgres.<ref>.
if [[ "$SUPABASE_DB_URL" =~ ^(postgres(ql)?://)postgres:(.*)@db\.([a-z0-9]+)\.supabase\.co:5432/(.*)$ ]]; then
  ref="${BASH_REMATCH[4]}"
  SUPABASE_DB_URL="${BASH_REMATCH[1]}postgres.${ref}:${BASH_REMATCH[3]}@aws-1-us-west-2.pooler.supabase.com:5432/${BASH_REMATCH[5]}"
  echo "Direct-connection URL detected; using the session pooler instead."
fi

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
supabase_dir="$repo_root/supabase"

psql_run() {
  psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 "$@"
}

psql_run -c "
  create table if not exists public.schema_migrations (
    filename    text primary key,
    applied_at  timestamptz not null default now()
  );
  -- Lock the tracking table away from the public API (anon key ships in the client bundle).
  -- RLS on with no policies: anon/authenticated see nothing; psql as table owner is unaffected.
  alter table public.schema_migrations enable row level security;
  revoke all on public.schema_migrations from anon, authenticated;
"

# Bootstrap: 04-07 are already live on the database (07 includes a data update that must
# not run again). Record them as applied without running them. 02 and 03 were never applied
# on prod (checked 12/11) and are fully idempotent, so they run normally.
for bootstrapped in \
  04_line_hours.sql \
  05_line_hours_blackouts.sql \
  06_line_hours_blackouts_receiving.sql \
  07_line_hours_blackouts_teams.sql
do
  psql_run -c "insert into public.schema_migrations(filename) values ('$bootstrapped') on conflict do nothing;"
done

applied=()
skipped=()

for file in "$supabase_dir"/[0-9][0-9]_*.sql; do
  [ -e "$file" ] || continue
  name="$(basename "$file")"

  already_applied="$(psql_run -t -A -c "select exists(select 1 from public.schema_migrations where filename = '$name');")"

  if [ "$already_applied" = "t" ]; then
    skipped+=("$name")
    continue
  fi

  tmp="$(mktemp)"
  cat "$file" > "$tmp"
  printf "\ninsert into public.schema_migrations(filename) values ('%s');\n" "$name" >> "$tmp"

  psql_run --single-transaction -f "$tmp"
  rm -f "$tmp"

  applied+=("$name")
done

echo "Applied: ${applied[*]:-none}"
echo "Skipped (already applied): ${skipped[*]:-none}"
