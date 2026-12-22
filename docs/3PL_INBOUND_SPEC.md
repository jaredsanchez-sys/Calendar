# 3PL Inbound Calendar — Spec v1 (ARC Ops)

Owner: Jared Sanchez · Drafted by Main 2026-12-21 · Status: v1.2 (12/21): manual confirm toggle, no paste; AB per-site layout
App: arc-ops.vercel.app · Source: GitHub jaredsanchez-sys/Calendar (push to main = prod deploy) · Supabase juwcrmnhnukxkjkkggcn

## 1. Goal
Track POs that do NOT land at Neato LV1 (Vegas). They ship straight from the supplier to a 3PL, never touch our warehouse, and carry no receiving or line hours. We still need to see when each one lands, where it lands, and whether that date is firm.

## 2. Scope
- New tab **3PL Inbound**, next to Line Hours. Its own month/week calendar, separate from the main Calendar.
- Existing tabs (Calendar, Posted Hours, Inbound Hours, Completed, Line Hours) are NOT changed.
- Out of scope v1: outbound from the 3PL to Amazon (TQL ship-outs such as Santa/Krampus/Vixen/Gary), costs, line hours.

## 3. Locations (3PLs) and legend
One color per location. The legend shows on the tab and is editable in the app (name + color), stored in the DB.

| Code (Haul warehouse_code) | Display name | Default color |
|---|---|---|
| TQL | TQL Cross-Dock | teal |
| ABONTARIO | AB Ontario, CA | blue |
| ABFTWORTH | AB Fort Worth, TX | orange |
| ABBATH | AB Bath, PA | purple |
| ABEDGERTON | AB Edgerton, KS | green |
| ABGASTON | AB Gaston, SC | red |

A new code arriving from the feed shows up grey with "unassigned color" until someone sets one in the legend.

## 4. Event types (only two)
| Type | Meaning | Look |
|---|---|---|
| Incoming Tentative | Arrival date is an estimate | Location color, outlined / light fill, ▽ |
| Incoming Confirmed | Arrival date is firm | Location color, solid fill, ▼ |

## 5. Event fields
PO #, supplier, location, arrival date, type (tentative/confirmed), cases, pallets, weight (lb), line count, note, received (yes/no + date), updated by/at.
Popup on click: all fields + the PO's private note. Edits allowed: arrival date, type, note, location (override).

**Confirm action (v1.2):** one-click "Mark Confirmed" / "Mark Tentative" toggle in the popup. NO paste box, NO email parsing. Optional manual fields only: pickup ref, pallets, weight. Jared flips it by hand when the ready email arrives.

## 6. Data feed (automatic, every 5 min via existing arcops-sheet-sync)
- Source: Supply Engine `IN - PO Exp` (PO#, Supplier, Arrival Due Date, Private Note, ordered/received qty, 3PL Received Date) + `PO Dest` tab (Destination, Confirmed?) + Haul `inventory_purchase_orders.warehouse_code`.
- A PO is in scope when its destination is not VEGAS: Haul warehouse_code is TQL or AB*, or PO Dest says TQL, or the private note says "SHIP TO TQL".
- Location: Haul warehouse_code first; else PO Dest TQL → TQL; else parse private note (e.g. "Ft. Worth, TX" → ABFTWORTH).
- Date: PO Exp Arrival Due Date. Type: the feed ALWAYS creates/keeps Tentative. Confirmed is set ONLY manually in the app (Jared flips it when the supplier's "ready for pickup" email arrives). The feed never sets or clears Confirmed.
- Do NOT use PO Dest for location of 941–946: those rows are blank there (default VEGAS) but are AB POs. Location rule order is Haul warehouse_code → private note → PO Dest.
- App edits to date/type/location hold until the sheet value changes (same rule as Line Hours sync).
- Received POs (Completed / 3PL received) stay on the calendar, shown dimmed with ✓, so history is visible.

## 7. Current in-scope POs (12/21)
- TQL: 912, 913, 918, 920 (received); 950, 951 (arr 12/30), 953, 954 (arr 1/3/27).
- NutriSource SFP stocking (Tuffy's): 946 + 945 Ontario CA, 944 Bath PA, 943 Edgerton KS, 942 Gaston SC, 941 Ft. Worth TX — all arr 12/29.

## 8. Build rules
- Schema change = new migration `supabase/12_tpl_inbound.sql`, merged via PR (no manual Supabase edits).
- Tests for: feed mapping, legend colors, tentative/confirmed render, app-edit hold.

## 9. Location layout (v1.2, Jared 12/21: AB sites by unique address, visually aligned)
- Source of truth = Haul warehouse_code (verified 12/21: 941 ABFTWORTH, 942 ABGASTON, 943 ABEDGERTON, 944 ABBATH, 945+946 ABONTARIO, 912/913/918/920 TQL). Haul po_number is zero-padded ("000946"); strip leading zeros. Haul ship_to_address is NULL for all, so street addresses come from the legend table (editable `address` field per location, initially blank).
- Each location gets: code, short badge (TQL, ONT, FTW, EDG, GSN, BTH), display name "AB Ontario, CA", address, color.
- Legend: TQL on its own, then an "AB" group header listing the 5 sites west→east. Clicking a legend item toggles that location on/off.
- Fixed stacking order in a day cell: TQL, ONT, FTW, EDG, GSN, BTH. Same site always in the same slot, so a multi-PO day like 12/29 (6 AB POs) reads as aligned rows.
- Chip text: "[badge] PO# · supplier short · truck x/y" (e.g. "ONT 946 · Tuffy's · 1/2"). Color is never the only signal; the badge is always shown. Tentative = outline/light fill, Confirmed = solid.
- Two POs to the same site on the same day (945+946 Ontario) show as two chips with the same badge, not merged.
- Week view gives each location its own horizontal lane (row), with days as columns.

## 10. v1.3 changes (Jared 12/22)
Lifecycle has three states, and Jared drives each one manually:
1. **Tentative**: the PO is placed but hasn't shipped. The date is an estimate. The feed inserts every PO in this state.
2. **Confirmed**: the supplier has confirmed a delivery date. Jared drags the event to that date and marks it Confirmed.
3. **Received/Shipped**: Jared marks this himself when the PO ships out.

### 10a. Manual Received/Shipped
- New migration 14 adds `received_manual boolean null` and `received_manual_at timestamptz` to tpl_inbound.
- Displayed received = `coalesce(received_manual, received)`. The feed keeps writing `received` (PO Status Completed) and NEVER touches `received_manual`, so a manual mark always wins. The feed contract is unchanged.
- The popup gets one status control with three buttons: Tentative / Confirmed / Received. Received sets `received_manual=true`; moving off Received sets it to false. Use targeted `.update().eq('po')` writes only.

### 10b. Drag to reschedule
- Chips can be dragged in both month and week view. A drop on a day writes ONLY `{arrival_date}` (plus updated_by/at). The existing shadow-column hold keeps that date until the sheet's date changes.
- In week view, a drop on a different location's lane changes the date only, never the location.
- Dropping on the same day is a no-op with 0 writes. Show a toast with an Undo.

### 10c. Drop the "x/y" truck suffix
- Remove `· 1/2` from chips. It reads like a date, and they're separate trucks anyway. Chip = "[badge] PO# · supplier", e.g. "ONT 945 · Tuffy's". The PO # already tells them apart.
- Show the private note's truck text in the popup only.

### 10d. Make the states obvious at a glance
- **Tentative**: dashed border in the location color, transparent background, muted/italic text, label "TENT" at the start of the chip.
- **Confirmed**: solid fill in the location color, bold white text, ▼, label "CONF".
- **Received/Shipped**: grey fill, strikethrough text, ✓.
- The legend shows a key for these three styles next to the location colors.
- Color must not be the only signal: the label text differs for each state.
