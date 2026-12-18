-- Migration 11 — Line Hours floor order backfill (2026-12-18)
-- The work list and the board both render "On the floor" (Current) shipments by sort_order now
-- (see lhFloorOrder in lib/prototype.ts and scheduleLane in lib/linehours.ts), but the floor queue
-- that's actually on the floor today was never stamped with an explicit order. Backfill the 7
-- current rows into the order they went on the floor.
--
-- Idempotent: `base` is computed from every row OTHER than these 7 ids, so re-running always
-- lands on the same 7 values no matter how many times this file is applied, and never drifts just
-- because some other row's sort_order changed in the meantime.
with base as (
  select coalesce(max(sort_order), -1) as m
  from line_hours_items
  where id not in (
    'lhbf-ea919', 'lhbf-lib915os', 'lhbf-krabs902', 'lhbf-doodlebob902', 'lhbf-karen902',
    'lhbf-illy922', 'lhbf-illy921'
  )
),
target(id, rank) as (
  values
    ('lhbf-ea919', 1),        -- Plankton
    ('lhbf-lib915os', 2),     -- Patrick
    ('lhbf-krabs902', 3),     -- Mr Krabs
    ('lhbf-doodlebob902', 4), -- Doodlebob
    ('lhbf-karen902', 5),     -- Karen
    ('lhbf-illy922', 6),      -- Squidward
    ('lhbf-illy921', 7)       -- Mrs Puff
)
update line_hours_items li
set sort_order = base.m + target.rank
from target, base
where li.id = target.id;
