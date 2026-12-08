-- Migration 08 — manual Arrival status override for Line Hours work items.
-- null = Auto (calendar-derived CONFIRMED/TENTATIVE, see lib/poconfirm.ts), or a manual
-- 'confirmed' / 'tentative' override that always beats the calendar. Idempotent.
alter table public.line_hours_items add column if not exists po_status text check (po_status in ('confirmed','tentative'));
notify pgrst, 'reload schema';
