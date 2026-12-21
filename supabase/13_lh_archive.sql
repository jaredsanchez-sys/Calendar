-- Migration 13 — Line Hours archive on clear (12 is reserved for tpl_inbound on another branch).
-- Clearing a shipment from the Line Hours work list (the ✕ button, the edit modal's Delete, or
-- any future delete path) used to be a hard `delete` on line_hours_items — the name, note (POs,
-- history), hours and dates were gone for good. This migration adds an append-only archive and a
-- `before delete` trigger that copies the full row into it first, so every delete path is covered
-- without the app code having to remember to do it. See docs/LH_ARCHIVE_SPEC.md.
-- Idempotent: safe to run more than once, same style as 04-11.

create table if not exists line_hours_archive (
  archive_id  bigserial primary key,
  item_id     text not null,
  name        text not null default '',
  type        text,
  date        timestamptz,
  l1          numeric not null default 0,
  l2          numeric not null default 0,
  l3          numeric not null default 0,
  l4          numeric not null default 0,
  done_l1     boolean not null default false,
  done_l2     boolean not null default false,
  done_l3     boolean not null default false,
  done_l4     boolean not null default false,
  priority    boolean not null default false,
  note        text,
  po_status   text,
  row_json    jsonb not null,
  pos         text[] not null default '{}',
  cleared_at  timestamptz not null default now(),
  cleared_by  text,
  restored_at timestamptz
);

create index if not exists line_hours_archive_cleared_idx on line_hours_archive(cleared_at desc);
create index if not exists line_hours_archive_pos_idx on line_hours_archive using gin(pos);

-- Best-effort PO-number parser: numbers inside parentheses, e.g. "Pearl (Illy 923)" -> {923}, plus
-- numbers next to a "PO"/"POs" mention, e.g. "POs 941, 942" -> {941,942}. A 3-4 digit number
-- (or any 9xx number) is treated as a PO; a 2-digit token like the "12.21" in "Scrape 12.21" never
-- matches, so it correctly parses to {}. Blank/partial results are fine — this is for display and
-- search only, never relied on for correctness. Mirrored in JS by parsePOs in lib/linehours.ts;
-- keep the two in agreement on the spec's test cases.
create or replace function lh_archive_parse_pos(p_name text, p_note text)
returns text[] language plpgsql immutable as $$
declare
  full_text text := coalesce(p_name, '') || ' ' || coalesce(p_note, '');
  chunk text;
  num text;
  out_pos text[] := '{}';
begin
  for chunk in select (regexp_matches(full_text, '\(([^)]*)\)', 'g'))[1]
  loop
    for num in select (regexp_matches(chunk, '\y(9\d{2}|\d{3,4})\y', 'g'))[1]
    loop
      if not (num = any(out_pos)) then
        out_pos := array_append(out_pos, num);
      end if;
    end loop;
  end loop;

  for chunk in select (regexp_matches(
    full_text,
    '\mPOs?\M[:#.]?\s*((?:9\d{2}|\d{3,4})(?:\s*(?:,|&|and)\s*(?:9\d{2}|\d{3,4}))*)',
    'gi'
  ))[1]
  loop
    for num in select (regexp_matches(chunk, '\y(9\d{2}|\d{3,4})\y', 'g'))[1]
    loop
      if not (num = any(out_pos)) then
        out_pos := array_append(out_pos, num);
      end if;
    end loop;
  end loop;

  return out_pos;
end;
$$;

-- updated_by is a real column on line_hours_items (supabase/04_line_hours.sql) — used directly as
-- cleared_by, no extra parameter needed.
create or replace function lh_archive_on_delete() returns trigger as $$
begin
  insert into line_hours_archive (
    item_id, name, type, date, l1, l2, l3, l4,
    done_l1, done_l2, done_l3, done_l4, priority, note, po_status,
    row_json, pos, cleared_by
  ) values (
    old.id, old.name, old.type, old.date, old.l1, old.l2, old.l3, old.l4,
    old.done_l1, old.done_l2, old.done_l3, old.done_l4, old.priority, old.note, old.po_status,
    to_jsonb(old), lh_archive_parse_pos(old.name, old.note), old.updated_by
  );
  return old;
end;
$$ language plpgsql;

drop trigger if exists lh_archive_on_delete on line_hours_items;
create trigger lh_archive_on_delete before delete on line_hours_items
  for each row execute function lh_archive_on_delete();

-- RLS: open all (no auth — same pattern as every other Line Hours table). Append-only from the
-- app: there is no delete path through the UI or lib/db.ts, by convention rather than a DB rule,
-- same as the rest of this schema.
alter table line_hours_archive enable row level security;
drop policy if exists "open all" on line_hours_archive;
create policy "open all" on line_hours_archive for all using (true) with check (true);

-- Bump app_state.data_updated_at the same way every other LH table does, so the 10s poll picks up
-- a restore's restored_at stamp.
drop trigger if exists line_hours_archive_bump on line_hours_archive;
create trigger line_hours_archive_bump after insert or update or delete on line_hours_archive for each statement execute function bump_data_updated_at();
