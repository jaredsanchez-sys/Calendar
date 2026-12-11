-- Migration 03 — shared "Show hours tracker" toggle
-- One app-wide boolean (no auth model, so app-wide == shared by everyone).
-- OFF by default: a fresh load shows the calendar only, with the Posted Hours /
-- Inbound Hours / ARC Pallets / Completed ARCs panels hidden.
--
-- Idempotent: safe to run more than once.
-- Applied by scripts/db-migrate.sh (never applied on prod before 12/11).

alter table app_state add column if not exists show_hours_tracker boolean not null default false;
