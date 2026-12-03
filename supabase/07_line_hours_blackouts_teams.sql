-- Migration 07 — days off pick teams: production / receiving / inbound.
-- production defaults true (a shutdown = production only). Old rows with receiving=true
-- meant receive/verify/pick all off, so they get inbound=true too. Idempotent.
alter table line_hours_blackouts add column if not exists production boolean not null default true;
alter table line_hours_blackouts add column if not exists inbound boolean not null default false;
update line_hours_blackouts set inbound = true where receiving = true and inbound = false;
