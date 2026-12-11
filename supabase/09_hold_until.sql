-- Migration 09 — "Hold until" date for Line Hours work items.
-- Separate from arrival: the truck can be here (date/po_status say CONFIRMED) while the
-- item still isn't workable yet (e.g. listings not live). null = no hold. See lib/linehours.ts
-- workableTime(). Idempotent.
alter table public.line_hours_items add column if not exists hold_until timestamptz null;
alter table public.line_hours_items add column if not exists hold_reason text null;
notify pgrst, 'reload schema';
