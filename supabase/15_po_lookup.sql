-- Migration 15 — PO info lookup table (docs/TPL_INBOUND_FEED.md).
-- Read-only from the app's perspective: main's feed sync fills this in (within ~5 min of a PO
-- showing up anywhere), the app only ever selects from it.
-- Idempotent: safe to run more than once, same style as 12/13/14. Touches nothing else.

create table if not exists po_lookup (
  po            text primary key,
  supplier      text,
  cases         numeric,
  line_count    integer,
  private_note  text,
  arrival_date  date,
  received      boolean,
  updated_at    timestamptz not null default now()
);

alter table po_lookup enable row level security;

drop policy if exists "open all" on po_lookup;
create policy "open all" on po_lookup for all using (true) with check (true);

notify pgrst, 'reload schema';
