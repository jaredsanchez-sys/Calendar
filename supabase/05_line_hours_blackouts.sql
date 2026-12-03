-- Migration 05 — Line Hours blackouts (days off, holidays, partial days)
-- One new table. No existing table is touched.
-- A row removes working time from start_date..end_date (inclusive), either all day or the
-- start_min..end_min window on each of those days. lines = '{}' means every line (warehouse
-- closed, so receiving pauses too); otherwise only the listed lines are off.
-- Idempotent: safe to run more than once.

create table if not exists line_hours_blackouts (
  id          text primary key,
  label       text not null default '',
  start_date  date not null,
  end_date    date not null,
  all_day     boolean not null default true,
  start_min   int not null default 420,
  end_min     int not null default 960,
  lines       int[] not null default '{}',
  created_by  text,
  created_at  timestamptz not null default now()
);

alter table line_hours_blackouts enable row level security;
drop policy if exists "open all" on line_hours_blackouts;
create policy "open all" on line_hours_blackouts for all using (true) with check (true);

drop trigger if exists line_hours_blackouts_bump on line_hours_blackouts;
create trigger line_hours_blackouts_bump after insert or update or delete on line_hours_blackouts for each statement execute function bump_data_updated_at();
