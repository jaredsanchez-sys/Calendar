-- Migration 12 — "3PL Inbound" tab (docs/3PL_INBOUND_SPEC.md)
-- Two brand-new tables: tpl_locations (the editable legend) and tpl_inbound (the PO rows).
-- Nothing here touches any existing table.
--
-- Idempotent: `create table if not exists` skips tables that already exist; the seed uses
-- `on conflict do nothing` so re-running never clobbers a legend row someone has since edited.

create table if not exists tpl_locations (
  code        text primary key,
  name        text not null,
  color       text not null,
  badge       text not null,
  address     text not null default '',
  sort_order  int not null default 999
);

-- Seed: the 6 known 3PLs (spec §3, §9), fixed stacking order TQL then the 5 AB sites west→east.
-- A location code the feed sees that isn't seeded here just shows up grey/"unassigned" in the
-- app (see lib/tplinbound.ts locationStyle) until someone sets it in the legend.
insert into tpl_locations (code, name, color, badge, sort_order) values
  ('TQL',        'TQL Cross-Dock',    '#2a9d8f', 'TQL', 0),
  ('ABONTARIO',  'AB Ontario, CA',    '#3b82f6', 'ONT', 1),
  ('ABFTWORTH',  'AB Fort Worth, TX', '#f4a261', 'FTW', 2),
  ('ABEDGERTON', 'AB Edgerton, KS',   '#2ecc71', 'EDG', 3),
  ('ABGASTON',   'AB Gaston, SC',     '#e63946', 'GSN', 4),
  ('ABBATH',     'AB Bath, PA',       '#9b5de5', 'BTH', 5)
on conflict (code) do nothing;

create table if not exists tpl_inbound (
  po                   text primary key,
  supplier             text not null default '',
  location_code        text,
  arrival_date         date,
  type                 text not null default 'tentative' check (type in ('tentative', 'confirmed')),
  cases                numeric,
  pallets              numeric,
  weight_lb            numeric,
  line_count           numeric,
  note                 text,
  private_note         text,
  received             boolean not null default false,
  received_date        date,
  pickup_ref           text,
  pallet_dims          text,
  updated_by           text,
  updated_at           timestamptz not null default now(),
  -- "Sheet last seen" shadow columns for the app-edit hold (see lib/tplinbound.ts mergeFeedRow
  -- and docs/TPL_INBOUND_FEED.md): the feed only overwrites arrival_date/location_code when its
  -- freshly-resolved value differs from the matching sheet_* column, so an app edit holds until
  -- the real source value changes. No sheet_type column — the feed never writes `type` past the
  -- initial insert, so there's nothing to hold there.
  sheet_arrival_date   date,
  sheet_location_code  text
);
create index if not exists tpl_inbound_arrival_idx on tpl_inbound(arrival_date);

-- RLS: open all (no auth — matches every other table in this app)
alter table tpl_locations enable row level security;
alter table tpl_inbound   enable row level security;

drop policy if exists "open all" on tpl_locations;
drop policy if exists "open all" on tpl_inbound;
create policy "open all" on tpl_locations for all using (true) with check (true);
create policy "open all" on tpl_inbound   for all using (true) with check (true);

-- Bump app_state.data_updated_at on any change, so the existing poll picks up 3PL Inbound
-- edits the same way it already does for every other table.
drop trigger if exists tpl_locations_bump on tpl_locations;
drop trigger if exists tpl_inbound_bump on tpl_inbound;
create trigger tpl_locations_bump after insert or update or delete on tpl_locations for each statement execute function bump_data_updated_at();
create trigger tpl_inbound_bump   after insert or update or delete on tpl_inbound   for each statement execute function bump_data_updated_at();

notify pgrst, 'reload schema';
