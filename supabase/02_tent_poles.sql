-- Migration 02 — Tent Pole events
-- Multi-day retail moments (Black Friday, Amazon Prime Day, ...) that span a date
-- range and carry an Amazon cut-off date. Stored as rows in `events` with
-- type = 'tentpole'; `date` holds the start date.
--
-- Idempotent: safe to run more than once.
-- Already applied directly against the database; bootstrapped into
-- public.schema_migrations by scripts/db-migrate.sh rather than re-run.

alter table events add column if not exists is_tent_pole boolean not null default false;
alter table events add column if not exists end_date     date;
alter table events add column if not exists cutoff_date  date;

create index if not exists events_tent_pole_idx on events(is_tent_pole) where is_tent_pole = true;
