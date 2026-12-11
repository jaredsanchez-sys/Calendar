-- Migration 04 — Line Hours tab
-- Two brand-new tables: line_hours_items (the work-item table) and
-- line_hours_people (the editable name list). Nothing here touches any
-- existing table — posted_rows and the 7-day pallet projection are untouched.
--
-- Idempotent: safe to run more than once. `create table if not exists` skips
-- tables that already exist; policies/triggers are dropped and recreated
-- (Postgres has no "create policy if not exists") so re-running stays in sync
-- with this file.
-- Already applied directly against the database; bootstrapped into
-- public.schema_migrations by scripts/db-migrate.sh rather than re-run.

create table if not exists line_hours_people (
  name        text primary key,
  sort_order  int not null default 0
);

insert into line_hours_people (name, sort_order) values
  ('Jared', 0), ('Allison', 1), ('Aziel', 2), ('Katherine', 3), ('Crystal', 4),
  ('Marina', 5), ('Shane', 6), ('Mike', 7), ('Ash', 8)
on conflict (name) do nothing;

create table if not exists line_hours_items (
  id          text primary key,
  name        text not null default '',
  type        text not null check (type in ('PO', 'Scrape', 'Current')),
  date        timestamptz,
  l1          numeric not null default 0,
  l2          numeric not null default 0,
  l3          numeric not null default 0,
  l4          numeric not null default 0,
  priority    boolean not null default false,
  done_l1     boolean not null default false,
  done_l2     boolean not null default false,
  done_l3     boolean not null default false,
  done_l4     boolean not null default false,
  updated_by  text,
  updated_at  timestamptz not null default now(),
  note        text,
  sort_order  int not null default 0
);
create index if not exists line_hours_items_sort_idx on line_hours_items(sort_order);

-- RLS: open all (no auth — matches every other table in this app)
alter table line_hours_items  enable row level security;
alter table line_hours_people enable row level security;

drop policy if exists "open all" on line_hours_items;
drop policy if exists "open all" on line_hours_people;
create policy "open all" on line_hours_items  for all using (true) with check (true);
create policy "open all" on line_hours_people for all using (true) with check (true);

-- Bump app_state.data_updated_at on any change, so the existing 10s poll
-- picks up Line Hours edits the same way it already does for every other
-- table. bump_data_updated_at() is defined in schema.sql.
drop trigger if exists line_hours_items_bump on line_hours_items;
drop trigger if exists line_hours_people_bump on line_hours_people;
create trigger line_hours_items_bump after insert or update or delete on line_hours_items for each statement execute function bump_data_updated_at();
create trigger line_hours_people_bump after insert or update or delete on line_hours_people for each statement execute function bump_data_updated_at();
