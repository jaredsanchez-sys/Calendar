# 3PL Inbound feed contract (for main's arcops-sheet-sync)

This is the write contract for the table the feed (running every 5 min, outside this repo)
must write to: `tpl_inbound`, plus its legend table `tpl_locations`. Schema:
`supabase/12_tpl_inbound.sql`. Reference implementation of the merge logic below:
`lib/tplinbound.ts` (`resolveLocation`, `isInScope`, `mergeFeedRow`) — mirror it exactly, these
rules are tested in `tests/tplinbound.test.ts`.

## Sources
- Supply Engine `IN - PO Exp`: PO#, Supplier, Arrival Due Date, Private Note, ordered/received
  qty, 3PL Received Date.
- Supply Engine `PO Dest` tab: Destination, Confirmed?.
- Haul `inventory_purchase_orders.warehouse_code` (and `po_number`, which is zero-padded —
  `"000946"` — strip leading zeros before matching against the PO Exp sheet's PO#).

## Scope
A PO is in scope (gets a row in `tpl_inbound`) when it does NOT land at Vegas. Use
`isInScope`/`resolveLocation`:
1. Haul `warehouse_code`, if present and not VEGAS/LV1/blank — wins outright.
2. Else parse the private note ("Ft. Worth, TX" → `ABFTWORTH`, "SHIP TO TQL" → `TQL`, and the
   same city-name parse for Ontario/Bath/Edgerton/Gaston → `ABONTARIO`/`ABBATH`/`ABEDGERTON`/
   `ABGASTON`).
3. Else PO Dest == "TQL" → `TQL`.
4. Otherwise the PO is Vegas-bound and out of scope — don't write a row (and if one exists from
   a previous run because the destination changed, that's a manual cleanup, not something this
   feed does automatically).

**PO Dest is deliberately last.** POs 941–946 have a blank PO Dest (which defaults to VEGAS) but
are genuine AB POs — only warehouse_code or the private note correctly resolves them.

## Per-PO write (one row per PO, keyed on the stripped PO number)
Every run, for every in-scope PO, upsert `tpl_inbound` by `po`. The columns split into two
groups:

**Always overwritten** (the feed owns these outright, no hold):
`supplier`, `private_note`, `cases` (ordered qty), `line_count`, `received` and
`received_date` (from 3PL Received Date — non-null means received).

**Hold until the sheet value changes** — `arrival_date` and `location_code`. Each has a shadow
column (`sheet_arrival_date`, `sheet_location_code`) holding the last value the feed itself
wrote. On each run, compare the freshly-resolved value against the shadow, not against the
current displayed column (an app edit may have changed the displayed value without you):
- If the resolved value equals the shadow → the source hasn't moved since you last wrote it.
  Leave `arrival_date`/`location_code` alone (an app edit, if any, holds) and leave the shadow
  as-is.
- If the resolved value differs from the shadow (including the shadow being null, i.e. first
  time you've seen this value) → write the new value into BOTH the displayed column and its
  shadow. This is also what happens on insert for a brand-new PO: both columns start equal.

**Never written by the feed, ever, past insert:** `type`. On insert, set `type = 'tentative'`.
On every later run, leave `type` out of the UPDATE entirely — don't even write `'tentative'`
again — so a manual "Mark Confirmed" in the app is never clobbered. The feed has no concept of
"confirmed"; that flag is set by Jared by hand when the 3PL's ready-for-pickup email arrives.

**Never written by the feed at all:** `note`, `pickup_ref`, `pallets`, `weight_lb`,
`pallet_dims`, `updated_by`, `updated_at`, `received_manual`, `received_manual_at`. Those are
app-only fields the feed must not touch on insert or update (leave them unset on insert; omit
them from the UPDATE).

`received_manual`/`received_manual_at` (added by `supabase/14_tpl_received_manual.sql`, app
spec §10a) are the app's manual "mark Received by hand" fields — the displayed received state is
`coalesce(received_manual, received)`, so the feed continuing to write its own `received`/
`received_date` every run (per the "always overwritten" group above) is correct and expected; it
just never wins once Jared has set `received_manual` by hand.

## tpl_locations
Read-only from the feed's perspective — never write to it. If a PO resolves to a location code
with no matching `tpl_locations` row, just write that code into `tpl_inbound.location_code`
as-is; the app renders unseeded codes grey ("unassigned color") until someone adds a legend
entry for it by hand.

## Hand-added rows (app's "+ Add event")
The app itself can insert a brand-new `tpl_inbound` row (the 3PL Inbound tab's "+ Add event",
or clicking an empty day/lane cell) — PO#, location, arrival date, and Tentative/Confirmed only;
there's no Received option in that popup. That insert leaves `sheet_arrival_date` and
`sheet_location_code` NULL (never sets them), which is how the feed tells a hand-added row apart
from one it created itself: a NULL `sheet_*` pair means "no shadow yet, the feed has never
written this row" (same as the `existing === null` insert branch in `mergeFeedRow` above). The
very next feed run that sees this PO therefore treats `arrival_date`/`location_code` as never
having a shadow — the feed overwrites them with its resolved value and sets the shadow to match,
same as any other first-time insert. In other words: once the feed catches up to a hand-added PO,
it takes over `arrival_date`/`location_code` the hold rule's normal way: no special-casing needed.

## po_lookup (supabase/15_po_lookup.sql) — read-only PO info for the add popup
A second table, `po_lookup(po, supplier, cases, line_count, private_note, arrival_date,
received, updated_at)`, keyed on the same stripped PO number as `tpl_inbound`. The feed should
keep it filled in for every PO it has seen anywhere (in scope or not — this is a lookup aid, not
a scope gate), within about 5 minutes of a PO first showing up. The app only ever reads this
table (one `select … eq('po', po)` when a PO# is typed into the add popup) — it never writes to
`po_lookup`, and a missing table, a missing row, or an error are all treated the same as "no info
yet," never an error.

## Example — the 12/21 in-scope set (spec §7)
- TQL: 912, 913, 918, 920 (received), 950, 951 (arrival 12/30), 953, 954 (arrival 1/3).
- AB (NutriSource SFP / Tuffy's stocking, all arrival 12/29): 946 + 945 → `ABONTARIO`,
  944 → `ABBATH`, 943 → `ABEDGERTON`, 942 → `ABGASTON`, 941 → `ABFTWORTH`.
