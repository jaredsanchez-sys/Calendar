-- Migration 10 — remove the legacy "Submit Bid Package" marker (2026-06-23) created before the
-- stable BID_MARKER_ID (-1) existed. Deleted by explicit id so it's idempotent and can never
-- catch a row created later. Without this, a false bid condition makes every admin load send a
-- DELETE for id -1 (hadMarker stays true because of this row).
delete from public.events where id = 1782228478491 and is_bid;
