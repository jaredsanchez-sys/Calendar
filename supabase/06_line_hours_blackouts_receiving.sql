-- Migration 06 — blackouts are production-only unless receiving is ticked.
-- receiving = true: receive/verify/pick also pause (warehouse closed, e.g. holidays).
-- Idempotent.
alter table line_hours_blackouts add column if not exists receiving boolean not null default false;
