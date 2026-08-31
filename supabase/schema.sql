-- Single-row counters table
create table app_state (
  id              int primary key default 1,
  queue_count     int default 0,
  queue_updated   timestamptz,
  dock_pallets    numeric default 0,
  dock_updated    timestamptz,
  data_updated_at timestamptz default now()
);
insert into app_state (id) values (1) on conflict do nothing;

-- Calendar events (inbound, outbound, shipment, bid markers)
create table events (
  id            bigint primary key,
  type          text not null,
  date          date not null,
  ship          text default '',
  po            text,
  l1            numeric,
  l2            numeric,
  l3            numeric,
  pallets       numeric,
  weight        numeric,
  bol           text,
  truck_arcs    text[] default '{}',
  shipped       boolean default false,
  shipped_at    text,
  notes         text,
  completed     boolean default false,
  linked_from   text,
  is_bid        boolean default false,
  sort_order    int
);
create index events_date_idx on events(date);
create index events_bid_idx on events(is_bid) where is_bid = true;

-- Manual inbound rows (unscheduled work)
create table manual_inbound (
  id          bigint primary key,
  ship        text default '',
  po          text default '',
  l1          numeric default 0,
  l2          numeric default 0,
  l3          numeric default 0,
  pallets     numeric,
  weight      numeric,
  completed   boolean default false,
  sort_order  int
);

-- Posted hours per line
create table posted_rows (
  id          text primary key,
  line        int not null check (line in (1,2,3)),
  ship        text not null,
  arc         text not null,
  hrs         numeric not null default 0,
  done        boolean default false,
  sort_order  int not null default 0
);
create index posted_rows_line_idx on posted_rows(line, sort_order);

-- Per-ARC pallet counts (keyed by "ship|arc")
create table arc_pallets (
  arc_key   text primary key,
  pallets   numeric not null default 0
);

-- Completed ARCs (with snapshot for undo)
create table completed_arcs (
  id              bigserial primary key,
  ship            text not null,
  arc             text not null,
  arc_k           text not null,
  completed_at    text,
  shipped         boolean default false,
  shipped_at      text,
  rows_snapshot   jsonb,
  sort_order      int
);

-- Trigger to bump app_state.data_updated_at on any mutation in the above tables
create or replace function bump_data_updated_at() returns trigger as $$
begin
  update app_state set data_updated_at = now() where id = 1;
  return null;
end; $$ language plpgsql;

create trigger events_bump after insert or update or delete on events for each statement execute function bump_data_updated_at();
create trigger manual_inbound_bump after insert or update or delete on manual_inbound for each statement execute function bump_data_updated_at();
create trigger posted_rows_bump after insert or update or delete on posted_rows for each statement execute function bump_data_updated_at();
create trigger arc_pallets_bump after insert or update or delete on arc_pallets for each statement execute function bump_data_updated_at();
create trigger completed_arcs_bump after insert or update or delete on completed_arcs for each statement execute function bump_data_updated_at();

-- RLS: open all (no auth — anyone with anon key can read/write)
alter table app_state       enable row level security;
alter table events          enable row level security;
alter table manual_inbound  enable row level security;
alter table posted_rows     enable row level security;
alter table arc_pallets     enable row level security;
alter table completed_arcs  enable row level security;

create policy "open all" on app_state       for all using (true) with check (true);
create policy "open all" on events          for all using (true) with check (true);
create policy "open all" on manual_inbound  for all using (true) with check (true);
create policy "open all" on posted_rows     for all using (true) with check (true);
create policy "open all" on arc_pallets     for all using (true) with check (true);
create policy "open all" on completed_arcs  for all using (true) with check (true);
