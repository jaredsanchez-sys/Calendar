-- Migration 14 — manual Received/Shipped mark (docs/3PL_INBOUND_SPEC.md §10a).
-- Displayed received = coalesce(received_manual, received): the feed keeps writing `received`
-- every run and never touches these two columns, so once Jared marks a PO Received by hand in
-- the app, that manual mark always wins. received_manual starts null (not false) — null means
-- "no manual mark yet, defer to the feed's `received`", which is not the same thing as "manually
-- un-received".
-- Idempotent: safe to run more than once, same style as 12/13. Touches nothing else.

alter table tpl_inbound add column if not exists received_manual boolean;
alter table tpl_inbound add column if not exists received_manual_at timestamptz;

notify pgrst, 'reload schema';
