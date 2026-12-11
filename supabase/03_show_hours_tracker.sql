-- Migration 03 — shared "Show hours tracker" toggle
-- One app-wide boolean (no auth model, so app-wide == shared by everyone).
-- OFF by default: a fresh load shows the calendar only, with the Posted Hours /
-- Inbound Hours / ARC Pallets / Completed ARCs panels hidden.
--
-- Idempotent: safe to run more than once.
-- Already applied directly against the database; bootstrapped into
-- public.schema_migrations by scripts/db-migrate.sh rather than re-run.

alter table app_state add column if not exists show_hours_tracker boolean not null default false;
