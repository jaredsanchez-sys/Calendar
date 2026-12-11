# ARC Ops Calendar — Portable Rebuild Spec

> **Read this whole document. Then build it end-to-end. No shortcuts. No behavior deviations.**

This is a self-contained spec for rebuilding the ARC Ops calendar (and every piece of logic that depends on it) inside an existing Next.js + Supabase + Vercel application. It captures the **exact behavior** of a warehouse-operations tracker that is running in production. You will not have access to the source of the running app — everything you need is in this document.

---

## AGENT RUNBOOK (Read this before anything else)

**You are a coding agent. Your human handed you this file and expects you to build the calendar and integrate it into their existing GitHub repo with zero further input from them.** Do NOT ask them clarifying questions unless you are genuinely stuck. Investigate the repo yourself. Make the safe defaults. Ship the work.

### Your job in one sentence

Integrate the calendar (and all its supporting logic) into the host repo, push a PR to GitHub, get the Vercel Preview deployment green, and report back with the Preview URL for verification.

### How to work

Follow these five phases in order. **Do not skip Phase 1.** It costs you 10 minutes and saves the human hours of back-and-forth.

**Phase 1 — Investigate (no code yet).** Answer the 11 preflight questions in Appendix S §0 by grepping and reading the host repo. Do NOT ask the human — figure it out from the code. Write your answers to `docs/ARC_OPS_INTEGRATION_NOTES.md`. If any question genuinely can't be answered from the code (e.g., "which Supabase project should I use"), then and only then ask the human.

**Phase 2 — Plan.** In the same notes file, pick:
- Scenario A (fresh project) or Scenario B (integrate into existing) — Appendix S §1 tells you how to decide.
- Whether DOM IDs need prefixing (§S.2). Default: yes, always prefix with `arc-`. Zero cost, prevents future breakage.
- Whether CSS needs scoping (§S.3). Default: yes, wrap in `.arc-ops`, scope every selector. Zero cost.
- Which Supabase collision strategy applies (§S.4). Default: if no collisions, use plain `public` schema; if any collision, use option 1 (separate `arc_ops` schema).
- Where to mount the route (§S.5). Default: `/calendar`. If `/calendar` is already taken, use `/ops`, then `/warehouse`.

Never leave a decision "for the human to make later." Pick a safe default and note it. If wrong, they'll tell you.

**Phase 3 — Build.** Follow Appendix S §1 (Scenario A or B) step-by-step. Copy code verbatim from the appendices — do not paraphrase, do not "improve" the source. If the TypeScript compiler yells at Appendix J code, either add `// @ts-nocheck` at the file top (matches source) or fix minimally without changing behavior. Prefer the former.

**Phase 4 — Verify.** Run `pnpm test` (or `npm test`) locally. All three test files in Appendix Q must pass. Run `pnpm build`. If either fails, fix and re-run — do NOT push broken code.

**Phase 5 — Ship.** Create a branch `feat/arc-ops-calendar`. Commit. Push. Open a draft PR against `main` (or `master` if that's the base branch). Wait for the Vercel Preview deployment. Once green, walk through Appendix S §S.11 checklist against the Preview URL yourself — you can automate a few of these with `curl` and headless-browser scripts if you want, but don't skip them. Report back to the human with:

- The PR URL.
- The Preview deployment URL.
- Which items in §S.11 you verified, and which you couldn't (be honest).
- Any decisions you had to make that a reasonable person could disagree with.
- Any missing env vars in Vercel that need adding before Production merge.

Then mark the PR ready for review.

### When to ask vs when to decide

- **Decide yourself:** anything covered by a "Default:" in Phase 2, anything where the safe/reversible choice is obvious, any TypeScript squabble, any naming choice, any test-fixture value.
- **Ask the human:** which Supabase project to use if there are multiple candidates, which GitHub base branch to PR against if unclear, whether to reuse an existing Vercel project or create a new one, anything that would delete or overwrite existing production data.

### Hard rules that override everything else

1. **NEVER `git push --force` to `main`.**
2. **NEVER delete rows from the events table** except in `resetAll` or single-event user-triggered delete. See §17 in the behavioral spec.
3. **NEVER commit `.env.local` or any file containing real secrets.** Add to `.gitignore` if not already present.
4. **NEVER change the host app's existing files** unless integration explicitly requires it (e.g., adding a dep to `package.json`). If you must change one, note it in the PR description with a one-line reason.
5. **NEVER skip Phase 1 investigation.** Guessing wastes the human's time.

### If you get truly stuck

Stop. Write what you know to `docs/ARC_OPS_INTEGRATION_NOTES.md` under a "BLOCKED" section. Push what you have to the branch. Report back to the human with the specific question, the specific file, and the specific line where you got stuck. Then wait.

---

If you are the human handing this to your agent: paste the entire file verbatim into the agent's prompt. If your agent has repo access, you may also drop it into `docs/` and tell the agent *"read `docs/CALENDAR_REBUILD_SPEC.md` end-to-end and follow the AGENT RUNBOOK. Build, test, push a PR. Don't ask me anything you can figure out from the repo."*

---

## 0. Meta

- **Target stack:** Next.js 14+ (App Router, TypeScript strict), React 18+, Supabase Postgres, Vercel deploy.
- **Source of truth:** The living implementation at `arc-ops` (production Warehouse Ops app). Behavior verbatim.
- **Rebuild flavor:** Full calendar + all supporting logic (bid marker, rename cascade, truck-arc assignment, posted-hours per-line rollup, ARC completion cascade, pallet counts, linked-from parent/child, bid projection engine, schedule engine).
- **NOT in scope:** Email digests, cron-based Resend integration, admin login via Supabase Auth. The source app uses an honor-system role toggle only. If the host app has its own auth, plug that in later.

---

## 1. Product Summary (What This Thing Is)

A single-page warehouse operations tracker built around a monthly calendar. The calendar is the entry point for planning; downstream tables (posted-hours per production line, ARC pallet counts, completed ARCs) all follow from it. There is exactly **one shared world state** — every device pointed at the URL sees the same data.

**Core workflow:**

1. **Plan** — Admin adds calendar events: scheduled outbound trucks (`ob_sched`), tentative outbound trucks (`ob_tent`), inbound deliveries (`inbound`), tentative inbound (`ib_tent`), and past shipments (`shipment`). Auto-generated "Submit Bid Package" reminder appears when projected pallet load exceeds 60.
2. **Build** — When an inbound arrives, its ARCs (per-work-item identifiers) appear in the Posted Hours tab. Three production lines (1, 2, 3) log hours per ARC. When ALL rows for an ARC across all three lines are marked `done`, the ARC aggregates into the Completed archive and disappears from Posted.
3. **Load** — Outbound truck events carry a `truckArcs` list — a set of ARC keys (`"Ship|ARC"`) assigned to that truck. When the truck is marked shipped, its ARCs mark as shipped too.
4. **Monitor** — Dock summary tracks available floor pallets vs. committed pallets vs. projected 7-day load. When projection crosses a threshold, the "Submit Bid Package" marker auto-appears on the calendar.

**Two roles:** Admin (edit) and Viewer (read-only). Purely client-side toggle — no server-side gate. The host app can layer real auth on top later.

---

## 2. Data Model — Supabase Schema

Six public tables. Create them exactly as specified. Column names, types, and defaults matter.

### 2.1 `events` — the calendar

```sql
create table public.events (
  id            bigint       primary key,
  type          text         not null,
  date          date         not null,
  ship          text         null default '',
  po            text         null,
  l1            numeric      null,
  l2            numeric      null,
  l3            numeric      null,
  pallets       numeric      null,
  weight        numeric      null,
  bol           text         null,
  truck_arcs    text[]       null default '{}',
  shipped       boolean      null default false,
  shipped_at    text         null,
  notes         text         null,
  completed     boolean      null default false,
  linked_from   text         null,
  is_bid        boolean      null default false,
  sort_order    int          null default 0
);
create index events_date_idx on public.events(date);
create index events_type_idx on public.events(type);
```

- **`id`**: `bigint` primary key. Application supplies IDs — client-generated `Date.now()` for user-created events; the sentinel `-1` for the auto-generated bid marker. **Do not use auto-increment.**
- **`date`**: PostgreSQL `date` type (no time component).
- **`truck_arcs`**: Postgres text array. Each element is an ARC key of the form `"Ship|ARC"` (pipe-separated, both parts trimmed).
- **`is_bid`**: `true` only for the auto-generated "Submit Bid Package" reminder (`id=-1`). See §5.
- **`linked_from`**: Free-form label of the manual-inbound row this event was promoted from. See §7.
- **`sort_order`**: Stable ordering within a calendar day. Renderer sorts by rank first (see §3.4), then by `sort_order` as tiebreaker.

### 2.2 `manual_inbound` — unscheduled inbound plans

```sql
create table public.manual_inbound (
  id          bigint       primary key,
  ship        text         null default '',
  po          text         null default '',
  l1          numeric      null default 0,
  l2          numeric      null default 0,
  l3          numeric      null default 0,
  pallets     numeric      null,
  weight      numeric      null,
  completed   boolean      null default false,
  sort_order  int          null default 0
);
```

Manual inbound rows are unscheduled inbound plans. Users list them ahead of dates. When one is promoted to the calendar, it becomes an `inbound` or `ib_tent` event and the manual row is deleted. Unlinking a linked event recreates the manual row.

### 2.3 `posted_rows` — hours logged per production line

```sql
create table public.posted_rows (
  id          text         primary key,
  line        int          not null check (line in (1, 2, 3)),
  ship        text         not null,
  arc         text         not null,
  hrs         numeric      not null default 0,
  done        boolean      null default false,
  sort_order  int          not null default 0
);
create index posted_rows_line_idx on public.posted_rows(line);
create index posted_rows_ship_arc_idx on public.posted_rows(ship, arc);
```

- **`id`**: `text` primary key. Client-generated, prefixed `"p"` + `Date.now()` (e.g., `p1782341888282`).
- **`line`**: constrained to 1, 2, or 3.
- Renderer groups by `line`, sorts within line by `sort_order`.

### 2.4 `arc_pallets` — pallet count per ARC

```sql
create table public.arc_pallets (
  arc_key   text     primary key,
  pallets   numeric  not null default 0
);
```

- **`arc_key`**: the pipe-separated `"Ship|ARC"` key (see §8 for exact format).
- **`pallets`**: numeric; may be fractional (e.g., 4.5 pallets, 8.16 pallets).

### 2.5 `completed_arcs` — archived finished ARCs

```sql
create table public.completed_arcs (
  id            bigserial    primary key,
  ship          text         not null,
  arc           text         not null,
  arc_k         text         not null,
  completed_at  text         null,
  shipped       boolean      null default false,
  shipped_at    text         null,
  rows_snapshot jsonb        null,
  sort_order    int          null default 0
);
create index completed_arcs_arc_k_idx on public.completed_arcs(arc_k);
```

- **`id`**: `bigserial` — the ONLY table that uses auto-increment. Every other table has app-generated IDs.
- **`arc_k`**: `"Ship|ARC"` key, denormalized for rename cascades and lookups.
- **`completed_at` / `shipped_at`**: `text` — stored as human-readable `Date.toLocaleString()` output, not ISO. (Yes, this is a departure from good practice. Keep it — the running app depends on the exact string format.)
- **`rows_snapshot`**: `jsonb` — array of `{line, id, ship, arc, hrs}` capturing the exact posted rows that aggregated into this completion. Enables undo (§11).

### 2.6 `app_state` — singleton config row

```sql
create table public.app_state (
  id                int          primary key,
  queue_count       int          null default 0,
  queue_updated     timestamptz  null,
  dock_pallets      numeric      null default 0,
  dock_updated      timestamptz  null,
  data_updated_at   timestamptz  null default now()
);
insert into public.app_state (id) values (1) on conflict (id) do nothing;
```

Exactly one row, `id = 1`. Holds the dock pallet counter, the marketplace queue counter, and a `data_updated_at` bumper that clients can watch to trigger a re-load (used as a fallback signal when realtime is off — see §14).

### 2.7 `snapshots` — server-side time-travel backups

```sql
create table public.snapshots (
  id           bigserial    primary key,
  created_at   timestamptz  not null default now(),
  source       text         not null,
  payload      jsonb        not null
);
create index snapshots_created_at_idx on public.snapshots(created_at desc);
```

See §13 for how these are created and restored.

### 2.8 RLS policies — OPEN

The source app uses honor-system roles only. RLS is fully open:

```sql
alter table public.events         enable row level security;
alter table public.manual_inbound enable row level security;
alter table public.posted_rows    enable row level security;
alter table public.arc_pallets    enable row level security;
alter table public.completed_arcs enable row level security;
alter table public.app_state      enable row level security;
alter table public.snapshots      enable row level security;

create policy "open all" on public.events         for all using (true) with check (true);
create policy "open all" on public.manual_inbound for all using (true) with check (true);
create policy "open all" on public.posted_rows    for all using (true) with check (true);
create policy "open all" on public.arc_pallets    for all using (true) with check (true);
create policy "open all" on public.completed_arcs for all using (true) with check (true);
create policy "open all" on public.app_state      for all using (true) with check (true);
create policy "snapshots open select" on public.snapshots for select using (true);
```

If the host app requires auth-gated writes, wrap the calendar's mutation calls in its own auth check — do NOT enforce it at RLS unless the host explicitly asks. The source app has always been open; downstream code assumes writes never fail on permission.

---

## 3. Event Types (Calendar Grid)

Five event types. Each with distinct fields, rendering, and behavior.

### 3.1 The five types

| type          | Real-world meaning                      | Class     | Icon | Color token       | Draggable | Editable in modal | Fields used                                             |
|---------------|-----------------------------------------|-----------|------|-------------------|-----------|-------------------|---------------------------------------------------------|
| `ob_sched`    | Outbound truck — scheduled/firm         | outbound  | ▲    | `--ob-sched` blue | admin     | admin             | ship (=truck name), bol, pallets, weight, truck_arcs, shipped, shipped_at, notes |
| `ob_tent`     | Outbound truck — tentative              | outbound  | △    | `--ob-tent` tan   | admin     | admin             | same as ob_sched                                        |
| `inbound`     | Inbound delivery                        | inbound   | ▼    | `--inbound` red   | admin     | admin             | ship (vendor), po, l1, l2, l3, pallets, weight, completed, linked_from |
| `ib_tent`     | Inbound — tentative                     | inbound   | ▽    | `--ib-tent` cyan  | admin     | admin             | same as inbound                                         |
| `shipment`    | In-house inventory already received     | inbound   | ◆    | `--shipment` green| admin     | admin             | same as inbound                                         |

**Class semantics:**
- `outbound` events feed the truck-loading UI (§8) and can be marked `shipped`.
- `inbound` events feed the Posted Hours tab (§9) via their `l1/l2/l3` fields. Their ARCs appear as pending posted-row candidates.

Notes on rendering:
- Event tile shows: `{icon} {ship || '—'}` for outbound; `{icon} {ship || po || '—'}` for inbound.
- Sub-line: pallet count if present, followed by `📎 hrs L1+L2+L3` for inbound if any line hours are set.
- Shipped outbound events render muted (opacity ~0.5) and can be hidden globally by the "Show shipped" toggle.

### 3.2 Auto bid-marker event

A sixth "virtual" event type is really just a specially-tagged `ob_tent` — see §5. Do not model it as its own type in the schema.

### 3.3 Calendar month grid

- 6 rows × 7 columns = **42 cells**. Always renders 6 full weeks so the layout is stable across months.
- Grid start: back-fill from the first day of month to the preceding Sunday. Cells outside the current month get a `dim` styling class (~40% opacity, not clickable-to-add for admin — but existing events on dim days still open).
- Weekday headers: Sun, Mon, Tue, Wed, Thu, Fri, Sat.

### 3.4 Event stacking order within a day

Events on the same day are sorted first by rank, then by `sort_order`. Rank function (verbatim from source):

```ts
function evRankFor(e: Event): number {
  if (e.type === 'shipment') return 0;
  if (e.is_bid) return 1;
  if (e.type === 'inbound') return 2;
  if (e.type === 'ob_sched') return 3;
  if (e.type === 'ib_tent') return 4;
  if (e.type === 'ob_tent') return 5;
  return 6;
}
```

Shipments always sit at the top (they represent past reality). Bid markers sit near the top so they're always visible. Then everything else.

### 3.5 Click / drag behaviors

- **Admin, click empty area of day cell:** opens Add Event modal, pre-filled with that date. Type dropdown defaults to `inbound`.
- **Admin, click event tile:** opens Edit Event modal.
- **Viewer, click event tile:** opens read-only detail panel (see §3.6).
- **Admin, click bid marker (id=-1):** opens Edit modal. **Saving strips the `is_bid` flag** — the event is "claimed" by the user and detaches from the auto-recompute logic (see §5).
- **Admin, drag an event tile:** hold, drop on any day cell (including cross-month dim cells). On drop, event's `date` changes and an `upsertEvent` fires. Bid markers are NOT draggable.
- **Drag visual:** dragged tile → opacity 0.4; hovered day cell → CSS class `drop-target` (subtle border highlight).
- No day-view or week-view; month-only.
- No keyboard shortcuts.

### 3.6 Read-only detail panel (Viewer)

When a viewer clicks an event, show a floating card with:
- Icon + type label + ship
- Date (formatted `Mon, Jun 24, 2026`)
- All populated fields as label/value pairs
- For outbound with `truck_arcs`: list each `Ship|ARC` with its pallet count and a status badge (see §8.3)
- For linked events: `🔗 Linked from plan: {linked_from}`
- Close on click-outside or Esc

### 3.7 Filter UI

Above the grid, a filter bar with:
- Six category toggles (`inbound`, `ib_tent`, `ob_sched`, `ob_tent`, `shipment`, `bid`) — checkbox-style; when unchecked, that class of event hides from the grid.
- A "Show shipped" toggle — when off, `ob_sched`/`ob_tent` events with `shipped=true` are hidden. Default: off.
- A search box — filters events by ship, PO, or any ARC name in `truck_arcs`. Case-insensitive.
- A "Clear / Check all" button — toggles all six category checkboxes on/off at once.

Filters are UI-only; they never affect what's persisted.

---

## 4. Role Model (Admin vs Viewer)

**Purely client-side.** No server-side gate.

- Role toggle in the top-right of the header — two buttons: `Viewer` and `Admin`. Click to switch. Persist selection in `localStorage` under `arc-ops-role`.
- Body element gets class `admin` when role is admin; CSS uses `.admin-only` to show admin-only inputs, buttons, drag handles, etc.
- All `.admin-only` inputs must be functionally disabled for viewers (not just hidden) — set `disabled` attribute in code, don't rely on CSS.
- Role change from admin → viewer must close any open modals and return to calendar tab.
- The host app can override this later by hard-coding role from its own auth session; the source app does not.

---

## 5. Auto Bid Marker (`id = -1`)

The calendar auto-generates a "Submit Bid Package" reminder when the projected pallet load exceeds a threshold within a window. This marker is a real row in the `events` table with the sentinel ID `-1`.

### 5.1 Row shape

```json
{
  "id": -1,
  "type": "ob_tent",
  "date": "2026-06-24",
  "ship": "Submit Bid Package",
  "is_bid": true
}
```

All other fields null / defaults.

### 5.2 When to compute

`syncBidMarker()` runs at the top of every `renderAll()` call. Sequence:

1. Filter out any existing `is_bid=true` events from the in-memory `events` array.
2. Compute `bidDay` via `computeProjection(threshold=60, windowDays=7)` (§16).
3. If `bidDay` is truthy: build the marker row above, push to in-memory events, upsert to DB **only if the date changed** from the last write (cache `_lastBidDayWritten`). This prevents write floods on unrelated renders.
4. If `bidDay` is null: do nothing (marker doesn't exist, DB doesn't get touched).

Store `_lastBidDayWritten` in a module-scoped variable, not localStorage — it's a per-session cache to reduce writes.

### 5.3 Special rendering

- Icon `●` instead of the type's normal icon.
- CSS class `bid` (purple/magenta text color) instead of type-based color class.
- Tooltip: `"Reminder: Submit Bid Package"`.
- Not draggable.
- No `sort_order` participation — always ranks as #1 within its day.

### 5.4 "Claiming" a bid marker

If an admin opens the bid marker in the edit modal and saves, the save handler **strips the `is_bid` flag** (and gives it a fresh `Date.now()` id via an insert-then-delete transformation, since `-1` is the special key). Once claimed:
- Auto-logic never touches it again.
- It becomes a normal `ob_tent` event that the user has customized.
- A new bid marker (fresh `-1`) will be recomputed on the next `renderAll()` if the projection still triggers.

### 5.5 Full-state rewrites must preserve `id=-1`

Any full-table clear on `events` must exclude `id=-1` (e.g., `delete from events where id != -1`) so the current bid marker survives a rewrite. The living app relies on this. See §12 for why full rewrites are being phased out entirely.

---

## 6. Linked-From (Manual Inbound → Calendar Event)

Users maintain a list of **unscheduled** inbound plans in the "Manual Inbound" table. When one is scheduled, it's promoted to a calendar event and the manual row is consumed.

### 6.1 Promotion flow

1. Admin opens Add Event modal on some date, picks type `inbound` or `ib_tent`.
2. Modal shows a dropdown "Link existing inbound plan (optional)" listing all `manual_inbound` rows.
3. Admin picks a plan → modal auto-fills ship, po, l1, l2, l3, pallets, weight from that manual row.
4. On save:
   - New event created with all filled fields.
   - Event's `linked_from` = the manual row's ship name (or PO if ship blank).
   - Manual row deleted from `manual_inbound` + from DB.

### 6.2 Unlink

Detail card / edit modal shows "Unlink" button when `linked_from` is set. On click:
1. Create a new manual_inbound row with the event's current ship, po, l1, l2, l3, pallets, weight (all cloned).
2. Clear the event's `linked_from`. Keep ship/l1/l2/l3/pallets/weight on the event — they don't strip.

### 6.3 Display

- Read-only detail: `🔗 Linked from plan: {label}`.
- Edit modal (admin): `🔗 Linked from plan: {label} — [Unlink]`.

### 6.4 What linked_from does NOT do

- It's a label, not a foreign key. Manual rows have their own IDs; `linked_from` is just a text hint of the origin.
- Renaming a manual row does not update `linked_from` on already-linked events.

---

## 7. Rename Cascade (The Trickiest Piece)

Renaming an ARC's `ship` or `arc` in the Posted Hours table triggers a **five-target cascade** to keep the world consistent. Every implementation MUST handle all five targets or data will fork.

### 7.1 Trigger

Inline edit on any Posted Hours row's `ship` or `arc` cell. On blur / commit:

```ts
const oldShip = row.ship;
const oldArc = row.arc;
const oldKey = arcKey(oldShip, oldArc);
const newShip = field === 'ship' ? newValue : oldShip;
const newArc  = field === 'arc'  ? newValue : oldArc;
const newKey = arcKey(newShip, newArc);
```

Where `arcKey` is defined once, globally:

```ts
export function arcKey(ship: string, arc: string): string {
  return `${(ship || '').trim()}|${(arc || '').trim()}`;
}
```

If `newKey === oldKey`, no-op. If `newShip === ''`, revert the edit (blank ships not allowed).

### 7.2 Cascade targets

**1. Posted rows across all three lines:**
```ts
[1, 2, 3].forEach(L => (posted[L] || []).forEach(x => {
  if (arcKey(x.ship, x.arc) === oldKey) {
    x.ship = newShip; x.arc = newArc;
  }
}));
await db.renamePostedArc(oldShip, oldArc, newShip, newArc);
```

**2. Completed ARCs:**
```ts
completed.forEach(c => {
  if (arcKey(c.ship, c.arc) === oldKey) {
    c.ship = newShip; c.arc = newArc; c.arcK = newKey;
  }
});
await db.renameCompletedArc(oldShip, oldArc, newShip, newArc, newKey);
```

**3. ARC pallets (merge if collision):**
```ts
if (arcPallets[oldKey] != null) {
  const merged = (arcPallets[newKey] || 0) + arcPallets[oldKey];
  arcPallets[newKey] = merged;
  if (newKey !== oldKey) {
    delete arcPallets[oldKey];
    await db.deleteArcPalletsByKey(oldKey);
  }
  await db.setArcPalletsCount(newKey, merged);
}
```

**4. Truck-arc assignments in events (rewrite + dedupe):**
```ts
const eventsTouched: Event[] = [];
events.forEach(ev => {
  if (Array.isArray(ev.truck_arcs) && ev.truck_arcs.includes(oldKey)) {
    ev.truck_arcs = [...new Set(ev.truck_arcs.map(k => k === oldKey ? newKey : k))];
    eventsTouched.push(ev);
  }
});
if (eventsTouched.length) await db.upsertEvents(eventsTouched);
```

**5. DB writes fire surgically per target** — not a full-state rewrite. Every target above must have a surgical DB write. Do not fall back to `saveAll()` for renames.

### 7.3 Why this is a cascade, not a foreign key

The source app models ARC identity as `"Ship|ARC"` at every join site. There's no `arcs` master table. This is not "correct" but it's the contract — do not refactor to a proper foreign key without explicit permission, because it changes migration paths for existing data.

---

## 8. Truck Arcs (Outbound Truck Loading)

Outbound truck events (`ob_sched`, `ob_tent`) carry a list of ARCs assigned to that truck: `event.truck_arcs = ["She-Ra|AVP1", "Torch|ORF2", ...]`.

### 8.1 Editor UI

The Edit Event modal, when type is `ob_sched` or `ob_tent`, shows a "Truck ARCs" picker:

```
Truck ARCs:
  [x] She-Ra   AVP1   [ready] 6/23 2:30 PM   8 pallets
  [x] Torch    ORF2   [building] finish 6/25 4:15 PM  4 pallets
  [ ] Storm    AVP1   [building] finish 6/26 9:00 AM  5 pallets
  [ ] ...
  Total: 12 pallets (2/3 ready)
```

Each row is a checkbox with the ARC's `Ship ARC` display and a status:
- **ready** — the ARC is in `completed_arcs`, not shipped, not on another unshipped truck.
- **building** — the ARC still has undone posted rows; show its projected finish date (from §16.1).

Blocked from selection:
- ARCs currently on another unshipped outbound truck. (Show the row disabled with a note "on truck: T3".)

Total pallets: sum of `arcPallets[k]` for each selected ARC key.

### 8.2 Save

On save: `event.truck_arcs = [...editingTruckArcs]`. `upsertEvent(event)`.

### 8.3 Shipping a truck

Shipping an outbound event marks all its ARCs as shipped:

```ts
async function toggleShipped(event: Event, checked: boolean) {
  event.shipped = checked;
  event.shipped_at = checked ? new Date().toLocaleString() : null;
  await db.upsertEvent(event);

  // Cascade to completed ARCs
  for (const arcK of event.truck_arcs || []) {
    const idx = completed.findIndex(c => c.arcK === arcK);
    if (idx >= 0 && !completed[idx].shipped === checked) {
      completed[idx].shipped = checked;
      completed[idx].shipped_at = checked ? event.shipped_at : null;
      if (completed[idx]._dbId != null) {
        await db.updateCompletedShipped(completed[idx]._dbId, checked, completed[idx].shipped_at);
      }
    }
  }
}
```

Un-shipping is the reverse — flips the flag on the truck AND on each ARC in its list.

### 8.4 Rendering on the calendar tile

Sub-line on outbound truck tiles: pallet count sum + count of ARCs (e.g., `12 pallets · 3 arcs`). If shipped, the tile mutes and shows a small ✓ badge.

---

## 9. Posted Hours (The Per-Line Tracker)

Three parallel tables — one per production line (1, 2, 3). Each row: `{id, line, ship, arc, hrs, done, sort_order}`.

### 9.1 UI shape

Three side-by-side columns, one per line. Each column has:
- Header: `Line 1` / `Line 2` / `Line 3`
- Row list (sorted by `sort_order`).
- Each row: `[ship input] [arc input] [hrs input] [done checkbox] [reorder handles]` (all admin-only). Viewer sees them as read-only cells.
- "Add" row at the bottom of each column: `[ship input] [arc input] [hrs input] [+ Add]` button.
- Column footer: total hours summed across all rows in that line.

### 9.2 Add row

Admin fills in ship, arc, hrs and clicks Add. Validation:
- Ship not blank.
- Arc not blank.
- Hrs is a number ≥ 0.

If valid:
```ts
const row = { id: 'p' + Date.now(), line, ship, arc, hrs, done: false, sort_order: posted[line].length };
posted[line].push(row);
await db.upsertPostedRow(line, row, row.sort_order);
```

### 9.3 Edit hours

Inline numeric input on the `hrs` cell. On blur:
- If `isNaN` or negative → revert to the previous value.
- Otherwise: `row.hrs = value; await db.upsertPostedRow(line, row, index)`.

### 9.4 Toggle `done`

Checkbox click:
```ts
row.done = !row.done;
await db.upsertPostedRow(line, row, index);
// Then check the ARC-complete cascade
```

Visual: done row gets `line-done` class (muted styling, all inputs disabled).

### 9.5 Reorder within line

Drag handle on each row. Reordering updates `sort_order` for all affected rows in that line. Fire `db.upsertPostedRow(line, r, newIndex)` for each moved row, or a bulk update — either way is fine, but the writes must be surgical, not a full-state rewrite.

### 9.6 THE COMPLETION CASCADE (Critical)

After toggling `done` on any row, run this cascade:

```ts
const k = arcKey(row.ship, row.arc);
const allRows: Array<{L: 1|2|3, x: PostedRow}> = [];
([1, 2, 3] as const).forEach(L => {
  (posted[L] || []).forEach(x => {
    if (arcKey(x.ship, x.arc) === k) allRows.push({ L, x });
  });
});
const allDone = allRows.length > 0 && allRows.every(o => o.x.done);

if (allDone) {
  // Snapshot the exact rows (with line & original hours) for undo.
  const snapshot = allRows.map(o => ({
    line: o.L, id: o.x.id, ship: o.x.ship, arc: o.x.arc, hrs: o.x.hrs
  }));
  const newCompleted = {
    ship: row.ship, arc: row.arc, arcK: k,
    completedAt: new Date().toLocaleString(),
    shipped: false,
    rows: snapshot,
  };
  completed.push(newCompleted);
  const insertedIdx = completed.length - 1;

  // Insert to DB, capture bigserial ID for future surgical ops.
  const dbId = await db.addCompleted(newCompleted, insertedIdx);
  completed[insertedIdx]._dbId = dbId;

  // Delete the posted rows for this ARC from ALL lines.
  await db.deletePostedRowsByArc(row.ship, row.arc);
  ([1, 2, 3] as const).forEach(L => {
    posted[L] = (posted[L] || []).filter(x => arcKey(x.ship, x.arc) !== k);
  });
}
```

**Key nuance:** if the ARC has rows on just one line (say only Line 1), and all Line 1 rows for that ARC are done, that's still `allDone` → aggregate. There's no "must span all 3 lines" rule.

**Undoing a `done` toggle** (row not-done again): does NOT reverse an existing completion. Undoing a completion goes through the Completed tab (§11).

---

## 10. ARC Pallets (Per-ARC Pallet Count)

A single `arcPallets` map: key = `arcKey(ship, arc)`, value = numeric pallet count. Backed by the `arc_pallets` Supabase table (§2.4).

### 10.1 Seed on load

When the app loads, for each posted row that has a legacy `pallets` field on it (older schema), migrate it into `arcPallets`:

```ts
([1, 2, 3] as const).forEach(line => posted[line].forEach(r => {
  const k = arcKey(r.ship, r.arc);
  if (arcPallets[k] == null && (r as any).pallets != null) {
    arcPallets[k] = (r as any).pallets;
  }
  delete (r as any).pallets;
}));
```

(In a fresh build with new schema, this migration is a no-op — you can drop it. But leave the code path; it's harmless and future-proof.)

### 10.2 UI

An "ARC Pallet Counts" table showing every unique active ARC (across posted rows, completed non-shipped, and truck_arcs). Columns:
- Ship
- ARC
- Pallets (editable input for admin, text for viewer)

Edit flow: numeric input, on blur → `arcPallets[key] = value; db.setArcPalletsCount(key, value)`. Validation: reject negative and NaN (revert).

### 10.3 Interaction with completion

When a Completed row is edited (admin can override pallet count on the completed archive), the same `arcPallets[key] = value; db.setArcPalletsCount(...)` fires. This means the "real finished count" replaces the estimate everywhere — completed record and pallet count table are always in sync.

### 10.4 What pallets do NOT do

- Do NOT auto-deplete when an ARC ships. The count is static. What changes is *whether* the ARC counts as available floor pallets, based on the completed record's `shipped` flag (§12.6, §16.2).

---

## 11. Completed ARCs (Archive)

The Completed tab lists every ARC that has been aggregated from Posted Hours. Admin-only tab (viewers don't see the tab button; role change from admin → viewer auto-switches away).

### 11.1 Row shape (in-memory)

```ts
interface CompletedArc {
  ship: string;
  arc: string;
  arcK: string;        // "Ship|Arc" key
  completedAt: string; // toLocaleString output
  shipped: boolean;
  shippedAt: string | null;
  rows: Array<{ line: 1|2|3, id: string, ship: string, arc: string, hrs: number }>;
  _dbId?: number;      // captured from bigserial after insert
}
```

### 11.2 Table

Columns:
- Ship
- ARC
- Completed at
- Shipped? (checkbox, admin-editable)
- Shipped at (auto-filled when checked; blank otherwise)
- Pallets (from `arcPallets`, editable per §10.3)
- Actions: `[Undo]` `[Delete]`

Sort: newest first (`completed.slice().reverse()`).

### 11.3 Undo

Click Undo (admin only). Requires:
- `shipped === false`
- Not currently on any unshipped truck (i.e., no event has `arc_k` in its `truck_arcs` and `shipped === false`).

If preconditions pass:
1. For each row in `rows_snapshot`: push back into `posted[row.line]`, upsert via `db.upsertPostedRow(row.line, row, posted[row.line].length - 1)`.
2. Delete from `completed_arcs` DB: `db.deleteCompleted(_dbId)`.
3. Splice out of in-memory `completed[]`.
4. Re-render.

If undo is blocked (shipped or on truck), disable the button and show a tooltip explaining why.

### 11.4 Delete

Two-click armed delete. First click: button turns red, text "Confirm?". Second click within 3 seconds: `db.deleteCompleted(_dbId)`, also removes from `arcPallets` (`db.deleteArcPalletsByKey(arcK)`), splice out.

### 11.5 Shipped toggle

Direct checkbox on each completed row. Toggling:
```ts
completed[i].shipped = checked;
completed[i].shipped_at = checked ? new Date().toLocaleString() : null;
await db.updateCompletedShipped(completed[i]._dbId!, checked, completed[i].shipped_at);
```

Shipped row gets `ib-done` class (muted styling, timestamp shown).

### 11.6 Old completed rows without snapshots

Legacy rows may have `rows === null`. For those:
- Undo button is disabled (no snapshot to rebuild from).
- Shipped toggle still works.
- Delete still works.

---

## 12. Persistence Contract (THE CRITICAL SECTION — read every line)

The source app's persistence layer has a bug pattern that has caused real data loss. **Your rebuild must NOT reproduce it.** This section specifies the correct contract.

### 12.1 Hard rule: NEVER delete-then-insert on `events`

The source app used to call `sb.from('events').delete().neq('id', -1)` inside a full-state save, then re-insert everything. This produces a data-loss window: if a stale client (one with an outdated in-memory view of events) triggers a save, it wipes every event the server has that isn't in the client's memory.

**Your rebuild must use surgical (per-row) writes for EVERY events mutation:**

- `upsertEvent(event)` — `sb.from('events').upsert(row, { onConflict: 'id' })`. Handles both create and update.
- `deleteEvent(id)` — explicit user-triggered delete only. Never as a side effect of a save.
- `upsertEvents(events[])` — bulk upsert for batch operations (e.g., rename cascade).

**Never** call `delete()` on the events table as part of any code path except:
- The user explicitly deleting a single event (via a UI action).
- A future explicit "reset all" action (which must require typed confirmation — see §12.4).

### 12.2 Apply the same rule to `completed_arcs`

Same reasoning. Use `addCompleted`, `updateCompletedShipped`, `deleteCompleted` — never delete-then-insert.

### 12.3 Full public API of `lib/db.ts` (implement all of these)

```ts
// --- Load ---
export async function loadAll(): Promise<PrototypeState>;

// --- Events ---
export async function upsertEvent(e: Event, sortOrder?: number): Promise<void>;
export async function upsertEvents(events: Event[]): Promise<void>;
export async function deleteEvent(id: number): Promise<void>;

// --- Manual inbound ---
export async function upsertManualInbound(m: ManualInbound, sortOrder?: number): Promise<void>;
export async function deleteManualInbound(id: number): Promise<void>;
export async function reorderManualInbound(orderedIds: number[]): Promise<void>;

// --- Posted rows ---
export async function upsertPostedRow(line: 1|2|3, r: PostedRow, sortOrder: number): Promise<void>;
export async function deletePostedRow(id: string): Promise<void>;
export async function deletePostedRowsByArc(ship: string, arc: string): Promise<void>;
export async function reorderPostedRows(line: 1|2|3, orderedIds: string[]): Promise<void>;
export async function renamePostedArc(oldShip: string, oldArc: string, newShip: string, newArc: string): Promise<void>;

// --- Arc pallets ---
export async function setArcPalletsCount(arcKey: string, pallets: number): Promise<void>;
export async function deleteArcPalletsByKey(arcKey: string): Promise<void>;

// --- Completed ARCs ---
export async function addCompleted(c: CompletedArc, sortOrder: number): Promise<number>; // returns bigserial id
export async function updateCompletedShipped(dbId: number, shipped: boolean, shippedAt: string | null): Promise<void>;
export async function deleteCompleted(dbId: number): Promise<void>;
export async function renameCompletedArc(oldShip: string, oldArc: string, newShip: string, newArc: string, newArcK: string): Promise<void>;

// --- App state ---
export async function setAppStateFields(partial: Partial<AppStateFields>): Promise<void>;

// --- Snapshots ---
export async function listSnapshots(limit?: number): Promise<Snapshot[]>;
export async function restoreFromSnapshot(id: number): Promise<void>;

// --- Explicit reset (dangerous — see §12.4) ---
export async function resetAll(newState: PrototypeState, options: { confirmedByUser: true }): Promise<void>;

// --- Sync gating ---
export function isSyncBusy(): boolean;
export function isReadyToWrite(): boolean;
export function markLoadSucceeded(): void;
```

### 12.4 Reset / import / restore

There is ONE code path allowed to delete-then-rewrite. It's the explicit "reset all" action, triggered by:
- User clicking Import → confirming the import wipes existing state.
- User clicking Restore Snapshot → confirming the restore replaces existing state.
- Any developer-facing hard reset button (behind admin-only + typed confirm).

Its signature MUST require a caller-side confirmation flag:

```ts
export async function resetAll(newState: PrototypeState, options: { confirmedByUser: true }): Promise<void>
```

Inside `resetAll`:
- Use a transactional rewrite where possible (delete + insert inside a single Postgres transaction via `sb.rpc(...)` if you can wire one up, or a serial per-table sequence otherwise).
- Even here, **NEVER** delete rows without inserting a full replacement in the same call. If the insert half fails, roll back the delete (or refuse to run the delete unless the new state's row count is > 0).

### 12.5 Load flow

```ts
async function loadAll(): Promise<PrototypeState> {
  const sb = getSupabase();
  const [appState, events, manual, posted, arcPal, completed] = await Promise.all([
    sb.from('app_state').select('*').eq('id', 1).maybeSingle(),
    sb.from('events').select('*').order('sort_order', { ascending: true, nullsFirst: false }),
    sb.from('manual_inbound').select('*').order('sort_order', { ascending: true, nullsFirst: false }),
    sb.from('posted_rows').select('*'),
    sb.from('arc_pallets').select('*'),
    sb.from('completed_arcs').select('*').order('sort_order', { ascending: true, nullsFirst: false }),
  ]);
  // throw on any .error; map to PrototypeState; then:
  markLoadSucceeded();
  return state;
}
```

### 12.6 Sync gating flags

Two module-scoped flags gate writes:

**`_loadSucceeded`** — set true only after `loadAll()` returns successfully. `isReadyToWrite()` returns this. Every write function must check this at the top and no-op if false. This prevents a boot-time load failure from letting the app write defaults over live data.

**`_saveInFlight` + `_lastSaveFinishedAt`** — for `isSyncBusy()`. Returns true if any write is currently in flight OR any write finished in the last 3 seconds. This is checked by the 10-second refresh poll (§14.2) to prevent read-after-write consistency issues.

### 12.7 ID generation & collisions

- **Events, manual_inbound:** `Date.now()` (milliseconds since epoch). Collisions extremely unlikely but not impossible if two mutations happen in the same ms on the same client.
- **Posted rows:** `'p' + Date.now()`.
- **Completed ARCs:** DB-assigned `bigserial`. Client waits for insert to return the id, then stores it on `._dbId` for subsequent surgical ops.

If you want to harden against `Date.now()` collisions, append a small random suffix: `` `${Date.now()}-${Math.floor(Math.random()*10000)}` ``. Not required, but recommended.

---

## 13. Snapshots (Time-Travel Restore)

Server-side JSONB snapshots taken by pg_cron every 30 minutes, retained for 7 days.

### 13.1 Schema

The `snapshots` table is defined in §2.7. `payload` shape:

```ts
{
  capturedAt: string;              // ISO
  events: EventRow[];              // exact DB rows
  manual_inbound: ManualRow[];
  posted_rows: PostedDbRow[];
  arc_pallets: ArcPalRow[];
  completed_arcs: CompletedRow[];
  app_state: AppStateRow | null;
}
```

### 13.2 Creation (pg_cron)

Deploy a pg_cron job that runs every 30 minutes:

```sql
select cron.schedule(
  'arc-ops-snapshot',
  '*/30 * * * *',
  $$
    insert into public.snapshots (source, payload)
    select
      'pg_cron',
      jsonb_build_object(
        'capturedAt', now(),
        'events',         coalesce((select jsonb_agg(row_to_json(e.*)) from public.events e), '[]'::jsonb),
        'manual_inbound', coalesce((select jsonb_agg(row_to_json(m.*)) from public.manual_inbound m), '[]'::jsonb),
        'posted_rows',    coalesce((select jsonb_agg(row_to_json(p.*)) from public.posted_rows p), '[]'::jsonb),
        'arc_pallets',    coalesce((select jsonb_agg(row_to_json(a.*)) from public.arc_pallets a), '[]'::jsonb),
        'completed_arcs', coalesce((select jsonb_agg(row_to_json(c.*)) from public.completed_arcs c), '[]'::jsonb),
        'app_state',      (select row_to_json(s.*) from public.app_state s where id = 1)
      );

    delete from public.snapshots where created_at < now() - interval '7 days';
  $$
);
```

(pg_cron is enabled by default on Supabase Hobby+ tiers.)

### 13.3 Restore UI

Snapshots tab or modal, admin-only. Shows the last N snapshots (default 50), newest first, with a summary row per snapshot:

```
2026-06-24 14:30 UTC · 76 events · 48 posted · 90 completed · 103 pallets · 0 manual · [Restore]
```

Restore requires typed confirmation ("type RESTORE to confirm").

On confirm:
1. `db.restoreFromSnapshot(id)` — reads the payload, calls `resetAll(payloadAsState, { confirmedByUser: true })`.
2. Reload the page after the restore returns.

### 13.4 Client-triggered snapshot (optional)

Not required, but if you want a "take snapshot now" button for admins, it inserts a row with `source = 'manual'` and the same payload shape.

---

## 14. Realtime Sync Strategy

### 14.1 Do NOT enable Supabase realtime

The living app tried it and found positive-feedback loops: every surgical write fires a change notification, including your OWN writes, so a rapid sequence of writes triggers a cascade of reloads → more writes → more reloads. Under burst load (e.g., dragging many events) this saturates the client.

Skip realtime. If a future need materializes, only wire it with a debounce > 3s AND a self-write filter.

### 14.2 Use a 10-second focus poll instead

When the tab is focused (`document.visibilityState === 'visible'`), poll `loadAll()` every 10 seconds — BUT skip the poll if `isSyncBusy()` is true. Guard with `!document.hidden` to pause polling when the tab is backgrounded.

```ts
setInterval(async () => {
  if (document.hidden) return;
  if (isSyncBusy()) return;
  const fresh = await loadAll();
  applyFreshState(fresh); // rebuild in-memory refs, re-render
}, 10_000);
```

### 14.3 App state bumper

Every surgical write function should also fire `db.setAppStateFields({ data_updated_at: 'now()' })` at the end (or the write functions should internally trigger it as a side-effect via a small helper). This gives the poll a fast-path signal: if `data_updated_at` hasn't changed since last poll, skip the full reload.

---

## 15. Schedule Engine (Line Hour Projection)

Hardcoded schedule of working hours per weekday, used to project when a not-yet-done ARC will finish based on remaining hours.

### 15.1 Schedule table

```ts
type Break = [Date, number]; // [startTime, minutes]
type DaySchedule = { start: Date; end: Date; breaks: Break[] };

// Mon-Thu identical, Fri shorter, weekends closed.
export const SCHEDULE: Record<number, DaySchedule | undefined> = {
  0: undefined,                                                              // Sun — closed
  1: { start: T(7,0), end: T(16,0), breaks: [[T(8,20),10],[T(10,20),10],[T(11,30),30],[T(13,50),10]] },
  2: { start: T(7,0), end: T(16,0), breaks: [[T(8,20),10],[T(10,20),10],[T(11,30),30],[T(13,50),10]] },
  3: { start: T(7,0), end: T(16,0), breaks: [[T(8,20),10],[T(10,20),10],[T(11,30),30],[T(13,50),10]] },
  4: { start: T(7,0), end: T(16,0), breaks: [[T(8,20),10],[T(10,20),10],[T(11,30),30],[T(13,50),10]] },
  5: { start: T(7,0), end: T(13,30), breaks: [[T(9,50),10],[T(11,30),30]] },  // Fri — half day
  6: undefined,                                                              // Sat — closed
};
```

(`T(h, m)` returns a `Date` on some reference day at that time — implementation detail; the schedule is compared modulo weekday, not modulo actual date.)

### 15.2 Finish-time computation

Given a start Date + remaining hours, walk forward through the schedule day-by-day, subtracting working time until remaining reaches zero. Skip breaks. Skip weekends. Return the resulting Date.

Rough shape:

```ts
export function projectFinish(startAt: Date, remainingHours: number): Date | null {
  let cursor = new Date(startAt);
  let remainingMs = remainingHours * 3600_000;
  while (remainingMs > 0) {
    const cfg = SCHEDULE[cursor.getDay()];
    if (!cfg) {
      // Skip to start of next working day
      cursor = advanceToNextWorkingDayStart(cursor);
      continue;
    }
    // Compute working ms available on this day from cursor to end (subtracting breaks after cursor)
    const dayMs = availableMsToday(cursor, cfg);
    if (dayMs >= remainingMs) {
      cursor = addMsSkippingBreaks(cursor, remainingMs, cfg);
      return cursor;
    }
    remainingMs -= dayMs;
    cursor = advanceToNextWorkingDayStart(cursor);
  }
  return cursor;
}
```

Do not model paid overtime. Do not model shift changes. The schedule is the schedule.

### 15.3 Per-ARC finish

For each active ARC, sum the max hours across its lines (an ARC building on all 3 lines finishes when the slowest line finishes — take the max of per-line remaining hours). Project each line independently, take the latest finish.

More precisely:

```ts
function projectArcFinish(ship: string, arc: string): Date | null {
  const k = arcKey(ship, arc);
  const perLine: Array<Date | null> = ([1, 2, 3] as const).map(L => {
    const remaining = (posted[L] || [])
      .filter(r => arcKey(r.ship, r.arc) === k && !r.done)
      .reduce((s, r) => s + Number(r.hrs || 0), 0);
    if (remaining === 0) return null;
    return projectFinish(now(), remaining);
  });
  const latest = perLine.filter(Boolean).sort((a, b) => a!.getTime() - b!.getTime()).at(-1);
  return latest || null;
}
```

---

## 16. Bid Projection Engine

Decides when to auto-generate the "Submit Bid Package" marker (§5).

### 16.1 Inputs

- `dockPallets` from `app_state`.
- For each active ARC (has any not-done posted rows): the projected finish date (§15.3) and its `arcPallets[key]` count.
- `threshold` (default 60).
- `windowDays` (default 7).

### 16.2 Algorithm

```ts
export function computeProjection(threshold = 60, windowDays = 7): Date | null {
  const today = startOfDay(new Date());
  const endOfWindow = addDays(today, windowDays);

  // 1. If dock already over threshold today, bid today.
  if (dockPallets > threshold) return today;

  // 2. Otherwise, walk through active ARCs sorted by finish date.
  const activeArcs = uniqueActiveArcs(); // set of arcKey with any undone posted row
  const projections = [...activeArcs]
    .map(k => ({ k, finish: projectArcFinishFromKey(k), pallets: arcPallets[k] || 0 }))
    .filter(p => p.finish && p.finish >= today && p.finish <= endOfWindow)
    .sort((a, b) => a.finish!.getTime() - b.finish!.getTime());

  // 3. Cumulative sum from today's dock, adding each ARC's pallets as its finish date lands.
  let cumulative = dockPallets;
  for (const p of projections) {
    cumulative += p.pallets;
    if (cumulative > threshold) return startOfDay(p.finish!);
  }
  return null;
}
```

### 16.3 What counts as "active"

An ARC is active if it has at least one posted row across any line where `done === false`. Once all rows are done and the completion cascade fires, the ARC is in `completed` — no longer "building." Completed-but-not-shipped ARCs count toward `dockPallets` implicitly via `floorPalletSum` (§16.4).

### 16.4 Floor pallet sum (for dock display, not projection)

```ts
export function floorPalletSum(): number {
  return completed
    .filter(c => !c.shipped)
    .filter(c => !isOnUnshippedTruck(c.arcK))
    .reduce((sum, c) => sum + (arcPallets[c.arcK] || 0), 0);
}
```

Available floor pallets = completed + not shipped + not committed to a truck. That's what the dock summary shows.

---

## 17. Data-Loss Safety Rules (HARD CONTRACT)

These are non-negotiable. Break any of them and you'll ship the same bugs the source app had.

1. **Events table: NEVER delete-then-insert as a save side effect.** Only surgical `upsert` / `delete` for individual events. Ever.
2. **Completed ARCs: same rule.** No bulk delete during save.
3. **`resetAll()` requires an explicit `{ confirmedByUser: true }` flag** at the callsite. No default parameter. The type system enforces this.
4. **`_loadSucceeded` gate on every write.** If the boot-time load failed, no writes fire. Period.
5. **`isSyncBusy()` gate on every read-refresh.** Never overwrite in-memory state while a write is in flight (or within 3s of one finishing).
6. **Empty-state guard on any batch write.** Before inserting a "full state" (even in `resetAll`), if the incoming state is empty AND the DB has rows, refuse and throw. This catches the catastrophic-wipe pattern.
7. **The bid marker (`id=-1`) is preserved through any events-table clear.** Any legacy code paths that DO clear the events table (only `resetAll` should) must exclude `id=-1`.
8. **Every surgical write includes a bump of `app_state.data_updated_at`.** Poll relies on this to short-circuit.
9. **ID generation guards against local collisions.** If two writes happen in the same millisecond on the same client, both must succeed. Prefer `Date.now() + '-' + Math.floor(Math.random() * 10000)` for text IDs, or use a monotonic counter for bigint IDs.
10. **Client backup mirror.** After every successful write, mirror the in-memory state to `localStorage` under `arc-ops-state-mirror`. If a future boot-time load fails, fall back to this mirror and warn the user — do NOT push it back to the DB automatically.

---

## 18. Timezone & Date Handling

- **Storage:**
  - `events.date` is Postgres `date` (no time).
  - `completed_arcs.completed_at`, `.shipped_at` and `events.shipped_at` are stored as `text` — the exact output of `new Date().toLocaleString()` on the writing client. **Do not migrate these to ISO.** The living app parses / displays them as-is.
- **In-memory:** dates are JavaScript `Date` objects. Convert on load/save at the persistence boundary.
- **Display:** the calendar grid uses local timezone. If a user opens the app in Tokyo, they see days in Tokyo local time. That's the source behavior.
- **DO NOT** try to normalize to UTC. Don't add timezone offsets. The source behavior is "browser local, always."

---

## 19. Integration Seams (For the Host App)

Assuming your host app is Next.js + Supabase + Vercel:

### 19.1 File layout

Recommend dropping the calendar as its own module:

```
app/
  calendar/
    page.tsx           # mounts the client-side calendar
    layout.tsx         # optional, minimal shell
lib/
  calendar/
    db.ts              # everything in §12
    calendar.ts        # the main app logic
    schedule.ts        # §15
    projection.ts      # §16
    arcKey.ts          # `arcKey()` helper, imported everywhere
    types.ts           # PrototypeState, Event, PostedRow, CompletedArc, etc.
supabase/
  01_schema.sql        # §2 schemas
  02_rls.sql           # §2.8 policies
  03_pgcron.sql        # §13.2 snapshot job
```

### 19.2 Route

Mount at `/calendar`. Client component. Server-render the shell, hydrate on the client. All state loading happens client-side after mount.

### 19.3 Supabase client

Use a singleton pattern:

```ts
// lib/calendar/supabase.ts
import { createClient, SupabaseClient } from '@supabase/supabase-js';

let _client: SupabaseClient | null = null;
export function getSupabase(): SupabaseClient {
  if (_client) return _client;
  _client = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { realtime: { params: { eventsPerSecond: 0 } } } // realtime disabled
  );
  return _client;
}
```

### 19.4 Env vars needed

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` — for the seed / restore scripts only; NEVER imported into client code.

### 19.5 Seed script

`scripts/seed-from-backup.ts` — takes a backup JSON file (shape: the same JSON blob a snapshot's `payload` uses), and populates the DB. Use the service-role key. Run once during initial setup.

### 19.6 Host app auth (optional)

If your host wants server-gated writes, wrap every mutation in an auth check at the callsite. Do NOT enforce it at RLS unless you also want to bump anon writes off completely — the calendar was designed for open RLS + client-side role.

---

## 20. What NOT to Do (Guardrails)

- **Do not** enable Supabase realtime on any of these tables.
- **Do not** call `sb.from('events').delete()` outside of `resetAll` or a single-event user-triggered delete.
- **Do not** introduce a foreign key from `posted_rows` to `arc_pallets` — ARC keys are strings, and the rename cascade requires you to update the key everywhere manually. FKs make cascades slower and rename-friendly cascades harder.
- **Do not** add a state-management library. Module-level `let` bindings work fine at this scale (~2 MB of data max). Redux/Zustand add friction here without value.
- **Do not** convert stored timestamps to ISO. The `text` type + `toLocaleString()` is intentional.
- **Do not** show the Completed tab to viewers.
- **Do not** add drag-and-drop for bid markers.
- **Do not** allow blank ship names on rename (revert).

---

## 21. Testing (Minimum Bar)

Vitest + jsdom. At minimum:

- **Schema round-trip:** each `X → row → X` mapping is lossless.
- **Rename cascade:** rename a ship → verify posted rows, completed rows, `arc_pallets` keys, and truck-arc entries all update. Verify pallet merge on collision.
- **Completion cascade:** three ARC rows across three lines, mark all done → verify aggregation to completed + posted rows deleted + snapshot rows correct.
- **Undo completion:** completed → undo → verify posted rows rebuilt exactly, completed row deleted.
- **Bid projection:** given a fixture with dock=50 and building ARCs finishing in the window, verify the correct `bidDay` returned.
- **Empty-state guard:** attempt `resetAll` with empty state while DB has rows → verify it refuses.
- **`_loadSucceeded` gate:** attempt any write before `markLoadSucceeded()` → verify it no-ops.
- **Realtime disabled:** import the Supabase client and confirm no realtime channels are opened.

---

## 22. Acceptance Criteria

Before shipping, verify these end-to-end in a browser:

- [ ] Calendar renders a full month with 6 rows.
- [ ] Every event type displays with the correct icon and color class.
- [ ] Admin can add an event, refresh, and see it persist.
- [ ] Viewer sees the same event, cannot edit it.
- [ ] Admin can drag an event across days; the change persists.
- [ ] Admin can rename an ARC in Posted; the rename propagates to all posted rows, the completed table, the pallet count, and any truck_arcs that referenced it.
- [ ] Toggling all posted rows for an ARC to `done` moves it to Completed with a snapshot.
- [ ] Undo on a Completed row restores the exact posted rows.
- [ ] Shipping a truck marks all its ARCs shipped; un-shipping reverses.
- [ ] Bid marker appears when projected pallet load crosses 60 within 7 days.
- [ ] Bid marker disappears when the projection no longer triggers.
- [ ] Explicitly deleting an event in the modal removes it — and nothing else.
- [ ] Snapshots list populates. Restoring a snapshot replaces state and reloads.
- [ ] Wiping the DB tables and re-loading the app does NOT auto-populate them from an empty client state (the `_loadSucceeded` gate holds).
- [ ] Two tabs open on the same URL see each other's writes within ~10 seconds via the poll.

---

## 23. Handoff Checklist for the Delivery Team

- [ ] Route mounted at chosen path.
- [ ] Env vars set on Vercel (both preview and production).
- [ ] SQL schema applied to Supabase project.
- [ ] RLS policies applied.
- [ ] pg_cron snapshot job scheduled.
- [ ] Backup JSON (if seeding from existing data) loaded via `scripts/seed-from-backup.ts`.
- [ ] All Vitest tests pass.
- [ ] `next build` completes cleanly.
- [ ] Manual acceptance criteria (§22) pass.
- [ ] README updated in host app noting the calendar module and its env vars.

---

# APPENDICES — Verbatim Source

The following appendices contain complete, verbatim source code from the running app. Where the spec above describes behavior, these appendices give you the *exact implementation* to work from. Copy them into your rebuild directly and adapt names/imports to your host app. Every file, every function, every CSS token below is production code.

---

## Appendix A — Complete `app/globals.css` (verbatim)

Design tokens (colors, spacing, typography) live in `:root`. Copy the full stylesheet into your host app's global CSS or scope it to a `.arc-ops` class. All event-type colors, event tile styling, modal styling, calendar grid, tables, filter chips, and drag states are here.

```css
:root{
  --bg:#0f1115; --surface:#171a21; --surface2:#1e222b; --line:#2a2f3a;
  --txt:#e6e8ec; --txt2:#9aa0ab; --txt3:#6b7280;
  --inbound:#dc2626; --inbound-t:#22d3ee; --ib-tent:#06b6d4;
  --ob-tent:#8d7b68; --ob-sched:#2563eb; --bid:#9333ea; --shipment:#16a34a;
  --accent:#e5532e; --danger:#ef4444; --ok:#10b981; --warn:#f59e0b;
  --radius:10px;
}
*{box-sizing:border-box;margin:0;padding:0}
body{background:var(--bg);color:var(--txt);font-family:ui-sans-serif,-apple-system,"Segoe UI",Roboto,sans-serif;font-size:14px;line-height:1.5}
.wrap{max-width:1280px;margin:0 auto;padding:18px 20px 60px}
header{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:18px}
.brand{display:flex;align-items:center;gap:12px}
.brand h1{font-size:18px;font-weight:600;letter-spacing:-.01em}
.clock{font-variant-numeric:tabular-nums;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:8px 14px;display:flex;flex-direction:column;align-items:flex-end}
.clock .t{font-size:18px;font-weight:600;letter-spacing:.02em}
.clock .d{font-size:11px;color:var(--txt2)}
.role{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--txt2)}
.toggle{background:var(--surface2);border:1px solid var(--line);border-radius:20px;padding:4px;display:flex;gap:2px;cursor:pointer}
.toggle button{border:none;background:transparent;color:var(--txt2);padding:5px 14px;border-radius:16px;font-size:12px;font-weight:500;cursor:pointer}
.toggle button.on{background:var(--accent);color:#fff}
.tabs{display:flex;gap:4px;border-bottom:1px solid var(--line);margin-bottom:20px;flex-wrap:wrap}
.tabs button{background:transparent;border:none;color:var(--txt2);padding:11px 16px;font-size:13px;font-weight:500;cursor:pointer;border-bottom:2px solid transparent;margin-bottom:-1px}
.tabs button.on{color:var(--txt);border-bottom-color:var(--accent)}
.panel{display:none}.panel.on{display:block}
.card{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:16px}
.row{display:flex;gap:16px;flex-wrap:wrap}
h2{font-size:15px;font-weight:600;margin-bottom:12px;display:flex;align-items:center;gap:8px}
/* calendar */
.cal-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:12px}
.cal-nav{display:flex;align-items:center;gap:8px}
.cal-nav button:not(.act){background:var(--surface2);border:1px solid var(--line);color:var(--txt);width:32px;height:32px;border-radius:8px;cursor:pointer;font-size:16px}
.cal-nav button.act{height:32px;display:inline-flex;align-items:center}
.cal-month{font-size:16px;font-weight:600;min-width:170px;text-align:center}
.grid7{display:grid;grid-template-columns:repeat(7,1fr);gap:6px}
.dow{font-size:11px;color:var(--txt2);text-align:center;padding:4px 0;font-weight:600;text-transform:uppercase;letter-spacing:.04em}
.cell{background:var(--surface2);border:1px solid var(--line);border-radius:8px;min-height:104px;padding:6px;cursor:pointer;position:relative;transition:border-color .12s}
.cell:hover{border-color:var(--accent)}
.cell.dim{opacity:.4}
.cell.today{border-color:var(--accent)}
.cell .dnum{font-size:12px;color:var(--txt2);font-weight:600;margin-bottom:4px}
.cell.today .dnum{color:var(--accent)}
.ev{font-size:10.5px;border-radius:5px;padding:2px 6px;margin-bottom:3px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border-left:3px solid}
.ev.inbound{background:rgba(220,38,38,.16);border-color:var(--inbound);color:#f5b5b5}
.ev.ib_tent{background:rgba(6,182,212,.14);border-color:var(--ib-tent);color:#a5ecf7}
.ev.ob_tent{background:rgba(141,123,104,.18);border-color:var(--ob-tent);color:#d8cabb}
.ev.ob_sched{background:rgba(37,99,235,.16);border-color:var(--ob-sched);color:#b3cafb}
.ev.bid{background:rgba(147,51,234,.18);border-color:var(--bid);color:#d8b4fe;font-weight:600}
.ev.shipment{background:rgba(22,163,74,.16);border-color:var(--shipment);color:#86efac}
.ev.shipped{opacity:.72;border-left-color:var(--ok)!important}
.ev[draggable="true"]{cursor:grab}
.ev-ic{font-size:8px;margin-right:3px;opacity:.85;vertical-align:middle}
.leg-ic{font-size:9px;margin-right:4px;color:var(--txt2)}
.fchip{font-size:11px;padding:4px 9px;border-radius:14px;border:1px solid var(--line);background:var(--surface2);color:var(--txt3);cursor:pointer}
.fchip.on{background:rgba(124,108,255,.14);border-color:var(--accent);color:var(--txt)}
.fchip-reset{font-size:11px;padding:4px 8px;border-radius:14px;border:none;background:none;color:var(--txt3);cursor:pointer;text-decoration:underline}
.cell.drop-target{outline:2px dashed var(--accent);outline-offset:-2px;background:rgba(124,108,255,.08)}
.legend{display:flex;gap:14px;flex-wrap:wrap;font-size:11.5px;color:var(--txt2);margin-top:12px}
.legend span{display:flex;align-items:center;gap:6px}
.dot{width:10px;height:10px;border-radius:3px;display:inline-block}
/* tables */
table{width:100%;border-collapse:collapse;font-size:13px}
th{text-align:left;color:var(--txt2);font-weight:600;font-size:11px;text-transform:uppercase;letter-spacing:.03em;padding:8px 10px;border-bottom:1px solid var(--line)}
td{padding:9px 10px;border-bottom:1px solid var(--line);font-variant-numeric:tabular-nums}
tr:last-child td{border-bottom:none}
.num{text-align:right}
.tag{font-size:10px;padding:2px 7px;border-radius:10px;font-weight:600}
.tag.cal{background:rgba(6,182,212,.18);color:var(--inbound-t)}
.tag.man{background:rgba(148,163,184,.18);color:#cbd5e1}
.pill{font-size:10px;padding:2px 8px;border-radius:10px;font-weight:600}
.line-hdr{background:var(--surface2);font-weight:600}
.line-hdr td{font-size:12px;letter-spacing:.02em}
.finish{font-weight:600;color:var(--ok);font-variant-numeric:tabular-nums}
.finish.next{color:#fbdca0}
.total-row td{font-weight:600;border-top:2px solid var(--line);background:var(--surface2)}
.drag-h{cursor:grab;color:var(--txt3);margin-right:8px;user-select:none;font-size:13px;display:none}
.admin .drag-h{display:inline}
.drag-h:active{cursor:grabbing}
.prow.dragging{opacity:.4}
.prow.drop-above td{box-shadow:inset 0 2px 0 var(--accent)}
.prow.drop-below td{box-shadow:inset 0 -2px 0 var(--accent)}
.ibrow.dragging{opacity:.4}
.ibrow.drop-above td{box-shadow:inset 0 2px 0 var(--accent)}
.ibrow.drop-below td{box-shadow:inset 0 -2px 0 var(--accent)}
tr.ib-done td{opacity:.45}
tr.ib-done td:first-child{opacity:1}
button.act{background:var(--surface2);border:1px solid var(--line);color:var(--txt);padding:7px 14px;border-radius:8px;cursor:pointer;font-size:12.5px;font-weight:500}
button.act:hover{border-color:var(--accent)}
button.act.primary{background:var(--accent);border-color:var(--accent);color:#fff}
button.icon{background:transparent;border:none;color:var(--txt3);cursor:pointer;font-size:14px;padding:4px}
button.icon:hover{color:var(--danger)}
.metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:16px}
.metric{background:var(--surface2);border:1px solid var(--line);border-radius:8px;padding:12px 14px}
.metric .lbl{font-size:11px;color:var(--txt2);text-transform:uppercase;letter-spacing:.03em}
.metric .val{font-size:22px;font-weight:600;margin-top:4px;font-variant-numeric:tabular-nums}
.filterbar{display:flex;gap:8px;align-items:center;margin-bottom:14px;flex-wrap:wrap}
select,input,textarea{background:var(--surface2);border:1px solid var(--line);color:var(--txt);padding:8px 11px;border-radius:8px;font-size:13px;font-family:inherit;line-height:1.45}
textarea{resize:vertical;min-height:54px}
input:focus,select:focus,textarea:focus{outline:none;border-color:var(--accent)}
/* modal */
.overlay{position:fixed;inset:0;background:rgba(0,0,0,.55);display:none;align-items:center;justify-content:center;z-index:50;padding:20px}
.overlay.on{display:flex}
.modal{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:22px;width:100%;max-width:440px;max-height:90vh;overflow:auto}
.modal h3{font-size:16px;margin-bottom:18px}
.field{margin-bottom:14px}
.field label{display:block;font-size:11.5px;color:var(--txt2);margin-bottom:6px;font-weight:600}
.field input,.field select,.field textarea{width:100%}
.field .hint{font-size:10.5px;color:var(--txt3);margin-top:4px}
.modal-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:20px;padding-top:16px;border-top:1px solid var(--line)}
.hrs3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px}
.admin-only{display:none}
.admin .admin-only{display:revert}
.admin .viewer-only{display:none}
#dockEditors{display:none}
.admin #dockEditors{display:flex}
.hrs-edit{font-variant-numeric:tabular-nums}
.name-edit{width:100%;max-width:140px;padding:3px 6px;font-size:12px;background:transparent;border:1px solid transparent;border-radius:5px}
.name-edit:hover{border-color:var(--line)}
.name-edit:focus{background:var(--surface2);border-color:var(--accent)}
tr.line-done td{opacity:.5;background:rgba(16,185,129,.06)}
.truck-arc-row{display:grid;grid-template-columns:20px 1fr auto;align-items:center;gap:10px;padding:6px 8px;border-radius:6px;cursor:pointer;text-align:left}
.truck-arc-row:hover{background:rgba(255,255,255,.04)}
.truck-arc-row.on{background:rgba(37,99,235,.12)}
.truck-arc-row.building .ta-name{color:var(--txt2)}
.ta-building{font-size:10.5px;color:var(--warn);font-style:italic;margin-left:6px;white-space:nowrap}
.truck-arc-row input{margin:0;width:16px;height:16px;cursor:pointer}
.truck-arc-row .ta-name{font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.truck-arc-row .ta-pal{font-size:12px;color:var(--txt2);white-space:nowrap;font-variant-numeric:tabular-nums}
#evShipWrap label{font-size:13px}
.ship-toggle{display:grid;grid-template-columns:18px 1fr;gap:11px;align-items:start;cursor:pointer;line-height:1.45;background:var(--surface2);border:1px solid var(--line);border-radius:8px;padding:11px 12px;font-size:13px;color:var(--txt);font-weight:400;margin-bottom:0}
.ship-toggle:hover{border-color:var(--txt3)}
.ship-toggle input{margin:0;width:16px;height:16px;margin-top:1px;cursor:pointer}
tr.needs-pal td{background:rgba(245,158,11,.10)}
tr.needs-pal td:first-child{box-shadow:inset 3px 0 0 var(--warn)}
.needs-tag{font-size:10px;color:var(--warn);margin-left:8px;white-space:nowrap}
.note{font-size:11.5px;color:var(--txt3);margin-top:8px}
```

---

## Appendix B — Complete SQL schema (verbatim)

Everything a fresh Supabase project needs. Includes the `app_state` trigger that auto-bumps `data_updated_at` on any table mutation — this is the signal the client's 10s poll uses to detect changes without paying for realtime.

```sql
-- Single-row counters table
create table app_state (
  id              int primary key default 1,
  queue_count     int default 0,
  queue_updated   timestamptz,
  dock_pallets    numeric default 0,
  dock_updated    timestamptz,
  data_updated_at timestamptz default now()
);
insert into app_state (id) values (1) on conflict do nothing;

-- Calendar events (inbound, outbound, shipment, bid markers)
create table events (
  id            bigint primary key,
  type          text not null,
  date          date not null,
  ship          text default '',
  po            text,
  l1            numeric,
  l2            numeric,
  l3            numeric,
  pallets       numeric,
  weight        numeric,
  bol           text,
  truck_arcs    text[] default '{}',
  shipped       boolean default false,
  shipped_at    text,
  notes         text,
  completed     boolean default false,
  linked_from   text,
  is_bid        boolean default false,
  sort_order    int
);
create index events_date_idx on events(date);
create index events_bid_idx on events(is_bid) where is_bid = true;

-- Manual inbound rows (unscheduled work)
create table manual_inbound (
  id          bigint primary key,
  ship        text default '',
  po          text default '',
  l1          numeric default 0,
  l2          numeric default 0,
  l3          numeric default 0,
  pallets     numeric,
  weight      numeric,
  completed   boolean default false,
  sort_order  int
);

-- Posted hours per line
create table posted_rows (
  id          text primary key,
  line        int not null check (line in (1,2,3)),
  ship        text not null,
  arc         text not null,
  hrs         numeric not null default 0,
  done        boolean default false,
  sort_order  int not null default 0
);
create index posted_rows_line_idx on posted_rows(line, sort_order);

-- Per-ARC pallet counts (keyed by "ship|arc")
create table arc_pallets (
  arc_key   text primary key,
  pallets   numeric not null default 0
);

-- Completed ARCs (with snapshot for undo)
create table completed_arcs (
  id              bigserial primary key,
  ship            text not null,
  arc             text not null,
  arc_k           text not null,
  completed_at    text,
  shipped         boolean default false,
  shipped_at      text,
  rows_snapshot   jsonb,
  sort_order      int
);

-- Snapshots (server-side backups)
create table snapshots (
  id           bigserial primary key,
  created_at   timestamptz not null default now(),
  source       text not null,
  payload      jsonb not null
);
create index snapshots_created_at_idx on snapshots(created_at desc);

-- Trigger: bump app_state.data_updated_at on any mutation in the tables the client watches.
-- This is what makes the 10s focus poll work without realtime — the poll reads
-- app_state.data_updated_at and skips the full reload if it hasn't moved.
create or replace function bump_data_updated_at() returns trigger as $$
begin
  update app_state set data_updated_at = now() where id = 1;
  return null;
end; $$ language plpgsql;

create trigger events_bump         after insert or update or delete on events         for each statement execute function bump_data_updated_at();
create trigger manual_inbound_bump after insert or update or delete on manual_inbound for each statement execute function bump_data_updated_at();
create trigger posted_rows_bump    after insert or update or delete on posted_rows    for each statement execute function bump_data_updated_at();
create trigger arc_pallets_bump    after insert or update or delete on arc_pallets    for each statement execute function bump_data_updated_at();
create trigger completed_arcs_bump after insert or update or delete on completed_arcs for each statement execute function bump_data_updated_at();

-- RLS: open all (no auth — anyone with anon key can read/write).
-- If the host app requires server-gated writes, layer that at the callsite, not RLS.
alter table app_state       enable row level security;
alter table events          enable row level security;
alter table manual_inbound  enable row level security;
alter table posted_rows     enable row level security;
alter table arc_pallets     enable row level security;
alter table completed_arcs  enable row level security;
alter table snapshots       enable row level security;

create policy "open all" on app_state       for all using (true) with check (true);
create policy "open all" on events          for all using (true) with check (true);
create policy "open all" on manual_inbound  for all using (true) with check (true);
create policy "open all" on posted_rows     for all using (true) with check (true);
create policy "open all" on arc_pallets     for all using (true) with check (true);
create policy "open all" on completed_arcs  for all using (true) with check (true);
create policy "snapshots read" on snapshots for select using (true);
```

pg_cron snapshot job (run once, requires `pg_cron` extension):

```sql
-- Enable if not already
create extension if not exists pg_cron;

select cron.schedule(
  'arc-ops-snapshot',
  '*/30 * * * *',
  $$
    insert into public.snapshots (source, payload)
    select
      'pg_cron',
      jsonb_build_object(
        'capturedAt', now(),
        'events',         coalesce((select jsonb_agg(row_to_json(e.*)) from public.events e), '[]'::jsonb),
        'manual_inbound', coalesce((select jsonb_agg(row_to_json(m.*)) from public.manual_inbound m), '[]'::jsonb),
        'posted_rows',    coalesce((select jsonb_agg(row_to_json(p.*)) from public.posted_rows p), '[]'::jsonb),
        'arc_pallets',    coalesce((select jsonb_agg(row_to_json(a.*)) from public.arc_pallets a), '[]'::jsonb),
        'completed_arcs', coalesce((select jsonb_agg(row_to_json(c.*)) from public.completed_arcs c), '[]'::jsonb),
        'app_state',      (select row_to_json(s.*) from public.app_state s where id = 1)
      );

    delete from public.snapshots where created_at < now() - interval '7 days';
  $$
);
```

---

## Appendix C — Complete TypeScript interfaces (verbatim from `lib/db.ts`)

Every interface used across the persistence layer and the app. Paste these into `lib/calendar/types.ts` in your host app.

```typescript
// ===== In-memory app shapes (camelCase; what the app manipulates) =====

export interface PrototypeEvent {
  id: number;
  type: string;                    // 'inbound' | 'ib_tent' | 'ob_sched' | 'ob_tent' | 'shipment'
  date: string;                    // ISO date 'YYYY-MM-DD'
  ship?: string;
  po?: string | null;
  l1?: number | null;
  l2?: number | null;
  l3?: number | null;
  pallets?: number | null;
  weight?: number | null;
  bol?: string | null;
  truckArcs?: string[];            // ["Ship|ARC", ...]
  shipped?: boolean;
  shippedAt?: string | null;
  notes?: string | null;
  completed?: boolean;
  linkedFrom?: string | null;
  _bid?: boolean;                  // true only for auto bid marker (id=-1)
}

export interface ManualInbound {
  id: number;
  ship?: string;
  po?: string;
  l1?: number;
  l2?: number;
  l3?: number;
  pallets?: number | null;
  weight?: number | null;
  completed?: boolean;
}

export interface PostedRow {
  id: string;                      // 'p' + Date.now()
  ship: string;
  arc: string;
  hrs: number;
  done?: boolean;
  // legacy: rows loaded from an old export may still carry pallets — migrate on load
  pallets?: number;
}

export interface CompletedArc {
  ship: string;
  arc: string;
  arcK: string;                    // "Ship|ARC"
  completedAt?: string;            // Date.toLocaleString() output — stored verbatim as text
  shipped?: boolean;
  shippedAt?: string | null;
  rows?: Array<{
    line: number | string;
    id: string;
    ship: string;
    arc: string;
    hrs: number;
  }>;
  _dbId?: number;                  // completed_arcs.id (bigserial) — captured on insert
}

export interface PrototypeState {
  events: PrototypeEvent[];
  manualInbound: ManualInbound[];
  posted: { 1: PostedRow[]; 2: PostedRow[]; 3: PostedRow[] };
  completed: CompletedArc[];
  arcPallets: Record<string, number>;
  queueCount: number;
  queueUpdated: string | null;
  dockPallets: number;
  dockUpdated: string | null;
  dataUpdatedAt: string;
}

// ===== DB row shapes (snake_case; what Supabase returns) =====

interface EventRow {
  id: number;
  type: string;
  date: string;
  ship: string | null;
  po: string | null;
  l1: number | null;
  l2: number | null;
  l3: number | null;
  pallets: number | null;
  weight: number | null;
  bol: string | null;
  truck_arcs: string[] | null;
  shipped: boolean | null;
  shipped_at: string | null;
  notes: string | null;
  completed: boolean | null;
  linked_from: string | null;
  is_bid: boolean | null;
  sort_order: number | null;
}

interface ManualRow {
  id: number;
  ship: string;
  po: string;
  l1: number;
  l2: number;
  l3: number;
  pallets: number | null;
  weight: number | null;
  completed: boolean;
  sort_order: number;
}

interface PostedDbRow {
  id: string;
  line: number;
  ship: string;
  arc: string;
  hrs: number;
  done: boolean;
  sort_order: number;
}

interface ArcPalRow {
  arc_key: string;
  pallets: number;
}

interface CompletedRow {
  id?: number;
  ship: string;
  arc: string;
  arc_k: string;
  completed_at: string | null;
  shipped: boolean;
  shipped_at: string | null;
  rows_snapshot: CompletedArc['rows'] | null;
  sort_order: number;
}

export interface SnapshotRow {
  id: number;
  created_at: string;
  source: string;
  payload: {
    capturedAt?: string;
    events: EventRow[];
    manual_inbound: ManualRow[];
    posted_rows: PostedDbRow[];
    arc_pallets: ArcPalRow[];
    completed_arcs: CompletedRow[];
    app_state: {
      queue_count?: number;
      queue_updated?: string | null;
      dock_pallets?: number;
      dock_updated?: string | null;
    } | null;
  };
}
```

---

## Appendix D — Complete `lib/supabase.ts` (verbatim)

```typescript
import { createClient, SupabaseClient } from '@supabase/supabase-js';

let _client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (_client) return _client;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY env vars.');
  }
  _client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return _client;
}
```

---

## Appendix E — Complete `lib/schedule.ts` (verbatim)

The finish-time projection engine. Operating hours are hardcoded — Mon-Thu full day with 4 breaks, Fri half day with 2 breaks, weekends off. `calcFinish` walks the clock day-by-day, skipping breaks and closed days.

```typescript
// Operating schedule: Mon–Thu 7:00–16:00 (with breaks at 8:20, 10:20, 11:30 lunch,
// 13:50); Fri 7:00–13:30 (with breaks at 9:50 and 11:30 lunch). Sat/Sun off.
//
// Time values are integer minutes-from-midnight. `calcFinish` consumes raw
// hour budgets and walks the clock forward day by day, skipping breaks and
// closed days, returning the exact finish Date plus a human label and the
// number of whole days out (0 == today).

export type BreakPair = [number, number]; // [start_minute, duration]
export interface DayConfig {
  start: number;
  end: number;
  breaks: BreakPair[];
}

export const M = (h: number, m: number = 0): number => h * 60 + m;

export const SCHEDULE: Record<number, DayConfig> = {
  1: { start: M(7), end: M(16),    breaks: [[M(8, 20), 10], [M(10, 20), 10], [M(11, 30), 30], [M(13, 50), 10]] },
  2: { start: M(7), end: M(16),    breaks: [[M(8, 20), 10], [M(10, 20), 10], [M(11, 30), 30], [M(13, 50), 10]] },
  3: { start: M(7), end: M(16),    breaks: [[M(8, 20), 10], [M(10, 20), 10], [M(11, 30), 30], [M(13, 50), 10]] },
  4: { start: M(7), end: M(16),    breaks: [[M(8, 20), 10], [M(10, 20), 10], [M(11, 30), 30], [M(13, 50), 10]] },
  5: { start: M(7), end: M(13, 30), breaks: [[M(9, 50), 10], [M(11, 30), 30]] },
};

export interface AdvanceResult {
  finishedMin: number | null;
  remainingWork: number;
}

export function advanceWithinDay(cfg: DayConfig | undefined, fromMin: number, workMin: number): AdvanceResult {
  if (!cfg) return { finishedMin: null, remainingWork: workMin };
  let clock = Math.max(fromMin, cfg.start),
    work = workMin;
  const breaks = cfg.breaks
    .map(([s, d]) => ({ bStart: s, bEnd: s + d }))
    .sort((a, b) => a.bStart - b.bStart);
  while (work > 0) {
    if (clock >= cfg.end) return { finishedMin: null, remainingWork: work };
    const inB = breaks.find((b) => clock >= b.bStart && clock < b.bEnd);
    if (inB) {
      clock = inB.bEnd;
      continue;
    }
    const nb = breaks.find((b) => b.bStart > clock);
    const segEnd = nb ? Math.min(nb.bStart, cfg.end) : cfg.end;
    const cap = segEnd - clock;
    if (work <= cap) return { finishedMin: clock + work, remainingWork: 0 };
    work -= cap;
    clock = segEnd;
  }
  return { finishedMin: clock, remainingWork: 0 };
}

export function fmtClock(min: number): string {
  const h = Math.floor(min / 60),
    m = Math.round(min % 60);
  const ap = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return h12 + ':' + String(m).padStart(2, '0') + ' ' + ap;
}

export interface FinishResult {
  finish: Date | null;
  label: string;
  daysOut: number;
}

export function calcFinish(now: Date, hoursNeeded: number, maxDays: number = 60): FinishResult {
  let work = Math.round(hoursNeeded * 60);
  if (work <= 0) return { finish: new Date(now), label: 'Complete', daysOut: 0 };
  const cur = new Date(now);
  let startMin = cur.getHours() * 60 + cur.getMinutes();
  for (let d = 0; d < maxDays; d++) {
    const cfg = SCHEDULE[cur.getDay()];
    if (cfg) {
      const from = d === 0 ? startMin : cfg.start;
      const { finishedMin, remainingWork } = advanceWithinDay(cfg, from, work);
      if (finishedMin !== null) {
        const f = new Date(cur);
        f.setHours(0, 0, 0, 0);
        f.setMinutes(finishedMin);
        return { finish: f, label: fmtClock(finishedMin), daysOut: d };
      }
      work = remainingWork;
    }
    cur.setDate(cur.getDate() + 1);
    cur.setHours(0, 0, 0, 0);
    startMin = 0;
  }
  return { finish: null, label: 'beyond horizon', daysOut: maxDays };
}
```

---

## Appendix F — Complete `lib/projection.ts` (verbatim)

The dependency-injected version of `computeProjection`. Used by tests. The prototype has its own internal copy (Appendix J) with identical semantics.

```typescript
export interface ProjectionItem {
  finish: Date;
  pallets: number;
}

export interface Projection {
  /** Sum of building pallets whose finish lands inside the window. */
  total: number;
  /** First date the running pallet total strictly exceeds threshold; null if it never does. */
  bidDay: Date | null;
  /** dock + total, rounded to 2 dp. */
  combined: number;
}

export function computeBidProjection(
  dockAvailable: number,
  buildingArcs: ProjectionItem[],
  now: Date,
  threshold: number = 60,
  windowDays: number = 7,
): Projection {
  const windowEnd = new Date(now);
  windowEnd.setDate(windowEnd.getDate() + windowDays);

  const inWin = buildingArcs
    .filter((it) => it.finish <= windowEnd)
    .slice()
    .sort((a, b) => a.finish.getTime() - b.finish.getTime());

  const total = Math.round(inWin.reduce((s, it) => s + it.pallets, 0) * 100) / 100;

  let bidDay: Date | null = null;
  if (dockAvailable > threshold) {
    bidDay = new Date(now);
  } else {
    let running = dockAvailable;
    for (const it of inWin) {
      running += it.pallets;
      if (running > threshold) {
        bidDay = it.finish;
        break;
      }
    }
  }

  return {
    total,
    bidDay,
    combined: Math.round((dockAvailable + total) * 100) / 100,
  };
}
```

---

## Appendix G — Complete `lib/pallet.ts` (verbatim)

Three-state pallet math + `arcKey` + `assignedToTruck` + rename-merge helper.

```typescript
// Three-state pallet math — extracted from the prototype for unit testing.
// Available (at dock) = built ARCs not shipped, not committed to a truck.
// Committed = built ARCs assigned to an unshipped truck (still on floor, spoken for).
// Floor occupancy = available + committed.

export interface CompletedItem {
  ship: string;
  arc: string;
  shipped?: boolean;
}

export interface TruckEvent {
  truckArcs?: string[];
  shipped?: boolean;
}

export function arcKey(ship: string, arc: string): string {
  return `${(ship || '').trim()}|${(arc || '').trim()}`;
}

export function assignedToTruck(ship: string, arc: string, events: TruckEvent[]): boolean {
  const k = arcKey(ship, arc);
  return events.some(
    (e) => Array.isArray(e.truckArcs) && e.truckArcs.includes(k) && !e.shipped,
  );
}

export function floorPalletSum(
  completed: CompletedItem[],
  arcPallets: Record<string, number>,
  events: TruckEvent[],
): number {
  const counted = new Set<string>();
  let sum = 0;
  completed
    .filter((c) => !c.shipped)
    .forEach((c) => {
      const k = arcKey(c.ship, c.arc);
      if (counted.has(k)) return;
      if (assignedToTruck(c.ship, c.arc, events)) return;
      counted.add(k);
      sum += arcPallets[k] || 0;
    });
  return Math.round(sum * 100) / 100;
}

export function committedPalletSum(
  completed: CompletedItem[],
  arcPallets: Record<string, number>,
  events: TruckEvent[],
): number {
  const counted = new Set<string>();
  let sum = 0;
  completed
    .filter((c) => !c.shipped)
    .forEach((c) => {
      const k = arcKey(c.ship, c.arc);
      if (counted.has(k)) return;
      if (!assignedToTruck(c.ship, c.arc, events)) return;
      counted.add(k);
      sum += arcPallets[k] || 0;
    });
  return Math.round(sum * 100) / 100;
}

export function floorOccupancy(
  completed: CompletedItem[],
  arcPallets: Record<string, number>,
  events: TruckEvent[],
): number {
  return (
    Math.round(
      (floorPalletSum(completed, arcPallets, events) +
        committedPalletSum(completed, arcPallets, events)) *
        100,
    ) / 100
  );
}

/**
 * The prototype's rename-migration path: when the user renames a ship/ARC and
 * the new (ship,arc) key collides with an existing entry, pallets must be
 * summed onto the new key and the old key removed. Mutates `arcPallets`.
 */
export function mergePallets(
  arcPallets: Record<string, number>,
  oldKey: string,
  newKey: string,
): void {
  if (arcPallets[oldKey] != null) {
    arcPallets[newKey] = (arcPallets[newKey] || 0) + arcPallets[oldKey];
    if (newKey !== oldKey) delete arcPallets[oldKey];
  }
}
```

---

## Appendix H — Complete Next.js mount (verbatim)

`app/layout.tsx`:

```tsx
import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'ARC Ops Calendar',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
```

`app/page.tsx`:

```tsx
'use client';
import { useEffect } from 'react';
import { PROTOTYPE_BODY_HTML } from '@/lib/prototype-body';
import { initApp } from '@/lib/prototype';

export default function Page() {
  useEffect(() => {
    initApp();
  }, []);
  return <div dangerouslySetInnerHTML={{ __html: PROTOTYPE_BODY_HTML }} />;
}
```

The pattern: `page.tsx` renders a static HTML shell (from `prototype-body.ts`), then `useEffect` fires `initApp()` which wires up all event handlers on the DOM. This bypasses React's rendering entirely — the app is imperative DOM manipulation. If your host app prefers idiomatic React, refactor at your own risk; the source app runs this way for a reason (direct DOM control avoids reconciler thrash on burst updates).

---

## Appendix I — Complete HTML skeleton (`lib/prototype-body.ts`, verbatim)

Exported as a single template string. Includes header, tabs, all four panels (Calendar, Posted, Inbound, Completed), and all four modals (Event edit, Event view, Manual inbound, Snapshots). Copy this file verbatim into your host app.

```typescript
export const PROTOTYPE_BODY_HTML = `
<div class="wrap" id="app">
  <header>
    <div class="brand">
      <h1>ARC Ops — Calendar &amp; Hours</h1>
      <span id="buildStamp" style="font-size:10px;color:var(--txt3);margin-left:10px;font-variant-numeric:tabular-nums" title="If this changes after a hard-refresh, you're now on the latest code">build —</span>
    </div>
    <div style="display:flex;align-items:center;gap:14px">
      <div class="role">
        <span>View as</span>
        <div class="toggle" id="roleToggle">
          <button data-role="admin" class="on">Admin (edit)</button>
          <button data-role="viewer">Viewer</button>
        </div>
      </div>
      <div class="clock"><span class="t" id="clockT">--:--</span><span class="d" id="clockD">—</span></div>
      <div style="display:flex;gap:6px">
        <button class="act" id="printWeekBtn" title="Print the next 7 days as a clean list" style="font-size:11px;padding:6px 10px">🖶 Week</button>
        <button class="act" id="printMonthBtn" title="Print the current month grid" style="font-size:11px;padding:6px 10px">🖶 Month</button>
      </div>
      <div class="admin-only" style="display:flex;gap:6px">
        <button class="act" id="exportBtn" title="Download all your data as a backup file" style="font-size:11px;padding:6px 10px">↓ Export</button>
        <button class="act" id="importBtn" title="Load data from a backup file" style="font-size:11px;padding:6px 10px">↑ Import</button>
        <button class="act" id="autoRestoreBtn" title="Restore from this browser's last auto-saved snapshot — every save is mirrored locally as a safety net" style="font-size:11px;padding:6px 10px">↺ Auto-restore</button>
        <button class="act" id="snapshotsBtn" title="Server-side time-travel snapshots — restore the whole app to any point in the past 7 days" style="font-size:11px;padding:6px 10px">📸 Snapshots</button>
        <button class="act" id="resetBtn" title="Clear saved data and reload demo seed" style="font-size:11px;padding:6px 10px">Reset</button>
        <input type="file" id="importFile" accept="application/json,.json" style="display:none">
      </div>
    </div>
  </header>

  <div class="tabs" id="tabs">
    <button data-tab="cal" class="on">Calendar</button>
    <button data-tab="posted">Posted Hours (live)</button>
    <button data-tab="inbound">Inbound Hours</button>
    <button data-tab="completed" class="admin-only">Completed (admin)</button>
  </div>

  <!-- CALENDAR -->
  <div class="panel on" id="panel-cal">
    <div class="card">
      <div class="cal-head">
        <div class="cal-nav">
          <button id="prevM">‹</button>
          <div class="cal-month" id="calMonth"></div>
          <button id="nextM">›</button>
          <button class="act" id="todayBtn" style="margin-left:8px">Today</button>
        </div>
        <button class="act primary admin-only" id="addEventBtn">+ Add event</button>
      </div>
      <div class="grid7" id="dowRow"></div>
      <div id="calFilters" style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:8px 0 2px">
        <input id="calSearch" placeholder="Filter by name / PO / ARC…" style="font-size:11.5px;padding:5px 9px;width:200px">
        <button class="fchip on" data-fcat="inbound">▼ Inbound</button>
        <button class="fchip on" data-fcat="ib_tent">▽ Inb Tent</button>
        <button class="fchip on" data-fcat="ob_sched">▲ Outbound</button>
        <button class="fchip on" data-fcat="ob_tent">△ Out Tent</button>
        <button class="fchip on" data-fcat="shipment">◆ Shipment</button>
        <button class="fchip on" data-fcat="_bid">● Bid</button>
        <button class="fchip on" data-fhideshipped="1" title="Toggle whether shipped trucks show">Show shipped</button>
        <button class="fchip-reset" id="fReset" title="Reset all filters">clear</button>
      </div>
      <div class="grid7" id="calGrid" style="margin-top:6px"></div>
      <div class="legend">
        <span><i class="dot" style="background:var(--inbound)"></i><span class="leg-ic">▼</span>Inbound Scheduled</span>
        <span><i class="dot" style="background:var(--ib-tent)"></i><span class="leg-ic">▽</span>Inbound Tentative</span>
        <span><i class="dot" style="background:var(--ob-sched)"></i><span class="leg-ic">▲</span>Outbound Scheduled</span>
        <span><i class="dot" style="background:var(--ob-tent)"></i><span class="leg-ic">△</span>Outbound Tentative</span>
        <span><i class="dot" style="background:var(--shipment)"></i><span class="leg-ic">◆</span>Shipment</span>
        <span><i class="dot" style="background:var(--bid)"></i><span class="leg-ic">●</span>Submit Bid Package</span>
      </div>
      <p class="note">Click any day to add an event (admin). Click an event to edit, promote status, or move its date. Drag a tile to another day to reschedule.</p>
    </div>
  </div>

  <!-- POSTED -->
  <div class="panel" id="panel-posted">
    <div class="card" style="margin-bottom:16px">
      <h2>Dock &amp; bid status</h2>
      <div id="dockSummary" class="metrics" style="grid-template-columns:repeat(4,1fr)"></div>
      <div id="dockEditors" class="admin-only" style="gap:16px;flex-wrap:wrap;margin-top:12px;align-items:flex-end"></div>
      <p class="note">Pallets at dock (available) = fully-built ARCs not yet shipped and not yet assigned to a truck. Dock status reflects that available number — 48–60 is the comfortable sweet spot. Committed pallets (on a truck, already bid) are shown separately and don't affect status. Projected 7-day load adds ARCs still being built that finish within 7 days; when available + projected is set to exceed 60, a "Submit Bid Package" event is auto-created on the day it crosses — telling you to be ready to bid. Assign ARCs to a truck (via an outbound event) to commit them; mark the truck shipped to clear them off the floor.</p>
    </div>
    <div class="metrics" id="postedMetrics"></div>
    <div class="card">
      <h2>Live per-line tracker <span style="font-weight:400;color:var(--txt3);font-size:12px">— finish times computed from the clock above</span></h2>
      <table id="postedTbl"></table>
      <p class="note">Each line runs its own ARC queue sequentially. Finish = when that ARC completes given remaining hours + the operating schedule (Mon–Thu 8h, Fri 5.83h, breaks absorbed). Admins can delete a completed ARC — the queue below it shifts earlier and it drops into the Completed archive.</p>
    </div>
    <div class="card" style="margin-top:16px">
      <h2>ARC pallet counts <span style="font-weight:400;color:var(--txt3);font-size:12px">— one pallet count per ARC, counted once across all lines</span></h2>
      <table id="arcPalTbl"></table>
      <p class="note">Each ARC (shipment + destination) appears once here. Enter its total pallet count — the figure you receive for the whole ARC. This feeds the projected 7-day load and the bid trigger; it's counted a single time no matter how many lines work the ARC.</p>
    </div>
  </div>

  <!-- INBOUND -->
  <div class="panel" id="panel-inbound">
    <div class="metrics" id="inboundMetrics"></div>
    <div class="card">
      <h2>Inbound hours (pending workload)</h2>
      <div class="filterbar">
        <label style="font-size:12px;color:var(--txt2)">Source</label>
        <select id="srcFilter">
          <option value="all">All</option>
          <option value="calendar">Calendar</option>
          <option value="manual">Manual</option>
        </select>
        <input id="shipSearch" placeholder="Search shipment or PO#…" style="flex:1;min-width:160px">
        <button class="act primary admin-only" id="addInboundBtn">+ Add manual row</button>
      </div>
      <table id="inboundTbl"></table>
    </div>
  </div>

  <!-- COMPLETED -->
  <div class="panel" id="panel-completed">
    <div class="card">
      <h2>Completed ARCs <span style="font-weight:400;color:var(--txt3);font-size:12px">— admin only</span></h2>
      <table id="completedTbl"></table>
    </div>
  </div>
</div>

<!-- EVENT MODAL -->
<div class="overlay" id="evOverlay">
  <div class="modal">
    <h3 id="evTitle">Add event</h3>
    <div class="field">
      <label>Category</label>
      <div style="display:flex;align-items:center;gap:10px">
        <span id="evTypeSwatch" style="width:16px;height:16px;border-radius:4px;flex:0 0 auto;background:var(--ib-tent)"></span>
        <select id="evType" style="flex:1">
          <option value="inbound" style="background:rgba(220,38,38,.16)">Inbound Scheduled</option>
          <option value="ib_tent" style="background:rgba(6,182,212,.14)">Inbound Tentative</option>
          <option value="ob_tent" class="ob-opt" style="background:rgba(141,123,104,.18)">Outbound Tentative</option>
          <option value="ob_sched" class="ob-opt" style="background:rgba(37,99,235,.16)">Outbound Scheduled</option>
          <option value="shipment" style="background:rgba(22,163,74,.16)">Shipment (in-house)</option>
        </select>
      </div>
    </div>
    <div class="field"><label>Date</label><input type="date" id="evDate"></div>
    <div id="evLinkedBanner" style="display:none;background:rgba(6,182,212,.12);border:0.5px solid var(--ib-tent);border-radius:8px;padding:8px 12px;margin-bottom:12px;font-size:12.5px;color:var(--inbound-t);display:none;align-items:center;justify-content:space-between;gap:10px">
      <span><span aria-hidden="true">🔗</span> <span id="evLinkedText"></span></span>
      <button class="act" id="evUnlinkBtn" style="font-size:11px;padding:4px 10px;white-space:nowrap">Unlink</button>
    </div>
    <div class="field" id="evLinkField" style="display:none">
      <label>Link existing inbound plan <span style="color:var(--txt3)">(optional)</span></label>
      <select id="evLinkPlan"><option value="">— none —</option></select>
      <div class="hint">Pulls shipment, PO, and hours from a plan in your Inbound Hours table. The plan row is consumed on save.</div>
    </div>
    <div class="field"><label id="evShipLbl">Shipment name</label><input id="evShip" placeholder="e.g. Mantis"></div>
    <!-- inbound fields -->
    <div class="ib-fields">
      <div class="field" id="evPOField"><label>PO number(s) <span style="color:var(--txt3)">(optional)</span></label><input id="evPO" placeholder="e.g. EA 763"></div>
      <div class="field"><label>L1 / L2 / L3 hours</label>
        <div class="hrs3"><input id="evL1" type="number" step="0.01" placeholder="L1"><input id="evL2" type="number" step="0.01" placeholder="L2"><input id="evL3" type="number" step="0.01" placeholder="L3"></div>
      </div>
      <div class="field"><label>Pallets / Weight</label>
        <div class="hrs3" style="grid-template-columns:1fr 1fr"><input id="evPallets" type="number" placeholder="Pallets"><input id="evWeight" type="number" placeholder="Weight"></div>
      </div>
    </div>
    <!-- ob fields -->
    <div class="ob-fields">
      <div class="field"><label>BOL number <span style="color:var(--txt3)">(optional)</span></label><input id="evBOL" placeholder="e.g. BOL-1029"></div>
      <div class="field">
        <label>ARCs on this truck <span style="color:var(--txt3)">— pick from completed / built ARCs</span></label>
        <div id="evTruckArcs" style="border:1px solid var(--line);border-radius:8px;padding:6px;max-height:200px;overflow:auto;background:var(--bg)"></div>
        <div id="evTruckSum" style="font-size:12px;color:var(--txt);margin-top:8px;font-weight:500;padding:7px 10px;background:var(--surface2);border-radius:6px"></div>
      </div>
      <div class="field"><label>Weight <span style="color:var(--txt3)">(optional)</span></label><input id="evWeightOB" type="number" placeholder="Weight" style="width:160px"></div>
      <div class="field" id="evShipWrap">
        <label class="ship-toggle"><input type="checkbox" id="evShipped"><span><b>Mark this truck shipped</b><br><span style="color:var(--txt3);font-size:11.5px">Removes its ARCs from the floor. Uncheck to undo.</span></span></label>
      </div>
      <div class="field"><label>Notes <span style="color:var(--txt3)">(optional)</span></label><textarea id="evNotes" rows="2" placeholder="Notes about this truck (carrier, dock door, special instructions…)"></textarea></div>
      <input type="hidden" id="evPalletsOB">
    </div>
    <div class="modal-actions">
      <button class="icon admin-only" id="evDelete" style="margin-right:auto;color:var(--danger)" title="Delete">Delete</button>
      <button class="act" id="evCancel">Cancel</button>
      <button class="act primary" id="evSave">Save</button>
    </div>
  </div>
</div>

<!-- EVENT DETAIL (read-only, viewers) -->
<div class="overlay" id="evViewOverlay">
  <div class="modal">
    <h3 id="evViewTitle">Event details</h3>
    <div id="evViewBody"></div>
    <div class="modal-actions" style="border-top:none;padding-top:6px">
      <button class="act primary" id="evViewClose">Close</button>
    </div>
  </div>
</div>

<!-- INBOUND MANUAL MODAL -->
<div class="overlay" id="inOverlay">
  <div class="modal">
    <h3>Add manual inbound row</h3>
    <div class="field"><label>Shipment name</label><input id="inShip" placeholder="e.g. Knuckles"></div>
    <div class="field"><label>PO number(s) <span style="color:var(--txt3)">(optional)</span></label><input id="inPO" placeholder="e.g. EA 758"></div>
    <div class="field"><label>L1 / L2 / L3 hours</label>
      <div class="hrs3"><input id="inL1" type="number" step="0.01" placeholder="L1"><input id="inL2" type="number" step="0.01" placeholder="L2"><input id="inL3" type="number" step="0.01" placeholder="L3"></div>
    </div>
    <div class="field"><label>Pallets / Weight</label>
      <div class="hrs3" style="grid-template-columns:1fr 1fr"><input id="inPallets" type="number" placeholder="Pallets"><input id="inWeight" type="number" placeholder="Weight"></div>
      <div class="hint">No calendar entry needed — this lives in the Inbound Hours table until you schedule it.</div>
    </div>
    <div class="modal-actions">
      <button class="act" id="inCancel">Cancel</button>
      <button class="act primary" id="inSave">Save</button>
    </div>
  </div>
</div>

<!-- SNAPSHOTS MODAL -->
<div class="overlay" id="snapOverlay">
  <div class="modal" style="max-width:560px">
    <h3>📸 Server-side snapshots</h3>
    <p class="note" style="margin-bottom:14px">Automatic point-in-time backups taken every 30 min, kept for 7 days. Pick one to restore your entire app to that exact state. Restoring REPLACES current data.</p>
    <div id="snapList" style="max-height:60vh;overflow:auto;border:1px solid var(--line);border-radius:8px;padding:6px;background:var(--bg)">Loading...</div>
    <div class="modal-actions" style="border-top:none;padding-top:6px">
      <button class="act" id="snapClose">Close</button>
    </div>
  </div>
</div>
`;
```

---

## Appendix J — Core `lib/prototype.ts` internals (verbatim)

Selected functions and constants from the ~1600-line monolithic app file. These are the ones the spec refers to and the rebuild must implement identically. Full file is 88 KB; the pieces below are the load-bearing kernels.

### J.1 Module constants + helpers

```typescript
// Pallets belong to the whole ARC (shipment+arc), not a single line. Keyed map avoids double-counting.
const arcKey = (ship: string, arc: string) => `${(ship||'').trim()}|${(arc||'').trim()}`;
const TRUCK_PALLET_TARGET = 28;  // pallets — comfortable max per truck
const TRUCK_PALLET_MAX = 30;     // pallets — hard ceiling; over this is too many

// Within-day event sort priority (lower = higher on the tile / list).
const evRankFor = (e: PrototypeEvent) => {
  if (e.type === 'shipment') return 0;
  if (e._bid) return 1;
  return { inbound: 2, ob_sched: 3, ib_tent: 4, ob_tent: 5 }[e.type] ?? 6;
};

// Category icons — meaning carried by shape, not just color (color-blind friendly).
// ▼ inbound (arriving) · ▲ outbound (leaving) · ◆ shipment (in-house) · ● bid reminder
const TYPE_ICON: Record<string, string> = {
  inbound: '▼', ib_tent: '▽', ob_sched: '▲', ob_tent: '△', shipment: '◆',
};
const iconFor = (e: PrototypeEvent) => e._bid ? '●' : (TYPE_ICON[e.type] || '');

const TYPE_LABEL: Record<string, string> = {
  inbound: 'Inbound Scheduled',
  ib_tent: 'Inbound Tentative',
  ob_sched: 'Outbound Scheduled',
  ob_tent: 'Outbound Tentative',
  shipment: 'Shipment',
};

const isInboundType = (t: string) => t === 'inbound' || t === 'ib_tent' || t === 'shipment';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (base: Date | string, n: number) => {
  const d = new Date(base);
  d.setDate(d.getDate() + n);
  return iso(d);
};

const fmtNum = (n: number | null | undefined) =>
  n == null ? '' : (Math.round(n * 100) / 100).toString();

const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const $$ = (s: string) => document.querySelectorAll(s) as NodeListOf<HTMLElement>;

// Stable ID for the auto bid marker so concurrent clients all upsert THE SAME row.
const BID_MARKER_ID = -1;

// localStorage keys for the client-side backup mirror.
const LS_BACKUP_KEY = 'arc-ops-state-mirror';
const LS_BACKUP_TS_KEY = 'arc-ops-state-mirror-ts';

// Bump this every deploy so the header stamp changes; users can confirm they're on latest.
const BUILD_VERSION = '2026-06-18-v9-no-realtime';
```

### J.2 Clock override (for testing/debugging)

```typescript
let nowOverride: Date | null = null;
function getNow(): Date { return nowOverride || new Date(); }
```

### J.3 `buildingArcs()` — per-ARC latest finish

```typescript
function buildingArcs(): Record<string, { ship: string; arc: string; finish: Date }> {
  const now = getNow();
  const arcFinish: Record<string, Date> = {};
  const info: Record<string, { ship: string; arc: string; finish: Date }> = {};
  [1, 2, 3].forEach(line => {
    let cursor = new Date(now);
    (posted[line] || []).forEach(r => {
      if (r.done) return;
      const res = calcFinish(cursor, r.hrs);
      if (res.finish) {
        cursor = res.finish;
        const k = arcKey(r.ship, r.arc);
        if (!arcFinish[k] || res.finish > arcFinish[k]) arcFinish[k] = res.finish;
        info[k] = { ship: r.ship, arc: r.arc, finish: res.finish };
      }
    });
  });
  Object.keys(info).forEach(k => info[k].finish = arcFinish[k]);
  return info;
}
```

### J.4 `computeProjection()` — bid marker computation

```typescript
// Projected 7-day load = pallets lines 1-3 still must build within 7 days (building-only).
// Bid day = the day AVAILABLE + projected building pallets first EXCEEDS 60.
// Floor starts at available (built, un-committed) pallets day-0; each building ARC adds on its
// finish day. Committed pallets are excluded (already bid). 48-60 is the comfortable sweet spot;
// over 60 is when a bid package should go out.
function computeProjection(threshold = 60, windowDays = 7) {
  const now = getNow();
  const windowEnd = new Date(now); windowEnd.setDate(windowEnd.getDate() + windowDays);
  const arcFinish: Record<string, Date> = {};
  [1, 2, 3].forEach(line => {
    let cursor = new Date(now);
    (posted[line] || []).forEach(r => {
      if (r.done) return;
      const res = calcFinish(cursor, r.hrs);
      if (res.finish) {
        cursor = res.finish;
        const k = arcKey(r.ship, r.arc);
        if (!arcFinish[k] || res.finish > arcFinish[k]) arcFinish[k] = res.finish;
      }
    });
  });
  const items: Array<{ finish: Date; pallets: number }> = [];
  Object.entries(arcFinish).forEach(([k, finish]) => {
    items.push({ finish, pallets: arcPallets[k] || 0 });
  });
  const inWin = items.filter(it => it.finish <= windowEnd).sort((a, b) => +a.finish - +b.finish);
  const projectedTotal = Math.round(inWin.reduce((s, it) => s + it.pallets, 0) * 100) / 100;

  const dock = dockTotal();
  let bidDay: Date | null = null;
  if (dock > threshold) {
    bidDay = new Date(now);
  } else {
    let running = dock;
    for (const it of inWin) {
      running += it.pallets;
      if (running > threshold) { bidDay = it.finish; break; }
    }
  }
  return { total: projectedTotal, bidDay, combined: Math.round((dock + projectedTotal) * 100) / 100 };
}
```

### J.5 `syncBidMarker()` — auto marker maintenance

```typescript
let _lastBidDayWritten: string | null = null;

function syncBidMarker() {
  if (role !== 'admin') return;  // only admin's session manages the marker (avoids cross-viewer dupes)
  const hadMarker = events.some(e => e._bid);
  events = events.filter(e => !e._bid);
  const { bidDay } = computeProjection();
  if (bidDay) {
    const marker: PrototypeEvent = {
      id: BID_MARKER_ID, type: 'ob_tent', date: iso(bidDay),
      ship: 'Submit Bid Package', _bid: true,
    };
    events.push(marker);
    if (_lastBidDayWritten !== marker.date) {
      void db.upsertEvent(marker);
      _lastBidDayWritten = marker.date;
    }
  } else if (hadMarker || _lastBidDayWritten !== null) {
    void db.deleteEvent(BID_MARKER_ID);
    _lastBidDayWritten = null;
  }
}
```

### J.6 Dock summary render (exact HTML)

```typescript
function renderDockSummary() {
  const proj = computeProjection();
  const dock = dockTotal();
  const committed = committedPalletSum();
  const occupancy = floorOccupancy();
  const [statusTxt, statusColor] = dockStatusLabel(dock);
  const floorSub = committed > 0
    ? `<div style="font-size:11.5px;color:var(--txt2);margin-top:4px">${fmtNum(occupancy)} on floor · <span style="color:var(--ob-sched)">${fmtNum(committed)} committed (leaving)</span></div>`
    : `<div style="font-size:11.5px;color:var(--txt2);margin-top:4px">${fmtNum(occupancy)} on floor</div>`;
  $('#dockSummary')!.innerHTML = `
    <div class="metric"><div class="lbl">Pallets at dock (available)</div><div class="val">${fmtNum(dock)}</div>${committed > 0 ? `<div style="font-size:10.5px;color:var(--txt3);margin-top:2px">${fmtNum(committed)} more committed to trucks</div>` : ''}</div>
    <div class="metric"><div class="lbl">Dock status</div><div class="val" style="font-size:18px;color:${statusColor}">${statusTxt}</div>${floorSub}<div style="font-size:10.5px;color:var(--txt3);margin-top:2px">sweet spot 48–60 available</div></div>
    <div class="metric"><div class="lbl">Total shipments in queue</div><div class="val">${queueCount}</div>${queueUpdated ? `<div style="font-size:10.5px;color:var(--txt3);margin-top:2px">updated ${queueUpdated}</div>` : ''}</div>
    <div class="metric"><div class="lbl">Projected 7-day load (pallets)</div><div class="val" style="color:${proj.combined > 60 ? 'var(--ob-tent)' : 'inherit'}">${fmtNum(proj.total)}</div><div style="font-size:10.5px;color:var(--txt3);margin-top:2px">+ ${fmtNum(dock)} available = ${fmtNum(proj.combined)} projected${proj.bidDay ? `<br><span style="color:var(--ob-tent)">exceeds 60 on ${proj.bidDay.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</span>` : ''}</div></div>`;
  $('#dockEditors')!.innerHTML = `
    <div><label style="font-size:11px;color:var(--txt2);display:block;margin-bottom:4px">Shipments in queue</label><input id="queueIn" type="number" value="${queueCount}" style="width:120px;padding:6px 8px"></div>
    <button class="act" id="dockSaveBtn">Update</button>`;
}

function dockStatusLabel(p: number): [string, string] {
  if (p > 60) return ['Over capacity', 'var(--danger)'];
  if (p >= 48) return ['Sweet spot', 'var(--ok)'];
  return ['Building up', 'var(--ob-tent)'];
}
```

### J.7 Boot sequence (top of `initApp`)

```typescript
export function initApp(): void {
  if (_initialized) return;
  _initialized = true;

  let dataUpdatedAt: string = new Date(0).toISOString();
  // ... all module-scoped `let` bindings (events, manualInbound, posted, completed, arcPallets, queueCount, ...)

  (async () => {
    const stampEl = $('#buildStamp');
    if (stampEl) stampEl.textContent = `build ${BUILD_VERSION}`;
    await loadPersisted();
    tickClock();
    renderAll();

    // ===== Focus-poll sync: pick up writes from other devices =====
    async function refreshFromDb() {
      if (isTypingPosted() || dragActive) return;
      if (db.isSyncBusy()) return;
      try {
        const incoming = await db.loadAll();
        if (!incoming.dataUpdatedAt) return;
        if (incoming.dataUpdatedAt <= dataUpdatedAt) return;
        events = incoming.events;
        manualInbound = incoming.manualInbound;
        posted = incoming.posted;
        completed = incoming.completed;
        arcPallets = incoming.arcPallets;
        queueCount = incoming.queueCount;
        queueUpdated = incoming.queueUpdated;
        dockPallets = incoming.dockPallets;
        dockUpdated = incoming.dockUpdated;
        dataUpdatedAt = incoming.dataUpdatedAt;
        renderAll();
      } catch (e) {
        console.error('refreshFromDb failed', e);
      }
    }
    window.addEventListener('focus', refreshFromDb);
    setInterval(refreshFromDb, 10_000);

    // Realtime DISABLED — see notes in §14 of the main spec.
  })();
}
```

### J.8 `loadPersisted()` — initial load from Supabase

```typescript
async function loadPersisted() {
  try {
    const d = await db.loadAll();
    if (Array.isArray(d.events)) events = d.events;
    if (Array.isArray(d.manualInbound)) manualInbound = d.manualInbound;
    if (d.posted && d.posted[1]) posted = d.posted;
    if (Array.isArray(d.completed)) completed = d.completed;
    if (d.arcPallets && typeof d.arcPallets === 'object') arcPallets = d.arcPallets;
    if (typeof d.queueCount === 'number') queueCount = d.queueCount;
    if (d.queueUpdated) queueUpdated = d.queueUpdated;
    if (typeof d.dockPallets === 'number') dockPallets = d.dockPallets;
    if (d.dockUpdated) dockUpdated = d.dockUpdated;
    if (d.dataUpdatedAt) dataUpdatedAt = d.dataUpdatedAt;
  } catch (e) {
    console.error('loadPersisted failed', e);
  }
}
```

### J.9 localStorage backup mirror

```typescript
function backupToLocalStorage() {
  if (!db.isReadyToWrite()) return;
  const state = { events, manualInbound, posted, completed, arcPallets, queueCount, queueUpdated, dockPallets, dockUpdated };
  const ts = new Date().toISOString();
  try {
    localStorage.setItem(LS_BACKUP_KEY, JSON.stringify({ version: 2, exportedAt: ts, ...state }));
    localStorage.setItem(LS_BACKUP_TS_KEY, ts);
  } catch (e) { /* quota or private-mode — ignore */ }
}

// Mirror state to localStorage whenever ANY surgical write fires (db dispatches this event).
if (typeof window !== 'undefined') {
  window.addEventListener('arc-ops-state-changed', () => {
    backupToLocalStorage();
    dataUpdatedAt = new Date().toISOString();
  });
}
```

### J.10 Export / Import handlers

```typescript
// Export — download JSON backup
$('#exportBtn')!.onclick = () => {
  const payload = {
    version: 2,
    exportedAt: new Date().toISOString(),
    events, manualInbound, posted, completed, arcPallets,
    queueCount, queueUpdated, dockPallets, dockUpdated,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  a.href = url;
  a.download = `arc-ops-backup_${stamp}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
};

$('#importBtn')!.onclick = () => ($('#importFile') as HTMLInputElement).click();

$('#importFile')!.onchange = (e: any) => {
  const file = e.target.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    let d: any;
    try { d = JSON.parse(reader.result as string); } catch (err) {
      alert('That file is not valid JSON — import cancelled.');
      e.target.value = ''; return;
    }
    if (!d || !Array.isArray(d.events) || !d.posted || !d.posted[1]) {
      alert('This does not look like an ARC Ops backup file — import cancelled. Nothing was changed.');
      e.target.value = ''; return;
    }
    // Safety: refuse "empty" imports that would wipe non-empty current data unless user explicitly confirms.
    const incomingCounts = {
      events: Array.isArray(d.events) ? d.events.length : 0,
      posted: ((d.posted?.[1])?.length || 0) + ((d.posted?.[2])?.length || 0) + ((d.posted?.[3])?.length || 0),
      completed: Array.isArray(d.completed) ? d.completed.length : 0,
    };
    const currentCounts = {
      events: events.length,
      posted: (posted[1]?.length || 0) + (posted[2]?.length || 0) + (posted[3]?.length || 0),
      completed: completed.length,
    };
    const incomingEmpty = incomingCounts.events === 0 && incomingCounts.posted === 0 && incomingCounts.completed === 0;
    const currentNonEmpty = currentCounts.events > 0 || currentCounts.posted > 0 || currentCounts.completed > 0;
    if (incomingEmpty && currentNonEmpty) {
      if (!confirm(`⚠ This backup file is EMPTY (0 events, 0 posted rows, 0 completed ARCs).\n\nImporting it will WIPE your current data:\n  • ${currentCounts.events} events\n  • ${currentCounts.posted} posted rows\n  • ${currentCounts.completed} completed ARCs\n\nClick OK only if you really want to wipe everything.`)) {
        e.target.value = ''; return;
      }
    }
    if (!confirm('Replace ALL current data with the contents of this file? Your current data will be overwritten (export first if you want to keep it).')) {
      e.target.value = ''; return;
    }
    events = d.events;
    manualInbound = Array.isArray(d.manualInbound) ? d.manualInbound : [];
    posted = d.posted;
    completed = Array.isArray(d.completed) ? d.completed : [];
    arcPallets = (d.arcPallets && typeof d.arcPallets === 'object') ? d.arcPallets : {};
    if (typeof d.queueCount === 'number') queueCount = d.queueCount;
    if (d.queueUpdated) queueUpdated = d.queueUpdated;
    if (typeof d.dockPallets === 'number') dockPallets = d.dockPallets;
    if (d.dockUpdated) dockUpdated = d.dockUpdated;
    e.target.value = '';
    renderAll();
    // Force the restored state to disk RIGHT NOW — don't wait for the debounce.
    db.flushSaves().then(() => alert('Import complete.'));
  };
  reader.readAsText(file);
};
```

### J.11 Print handlers

```typescript
function eventPrintLine(e: PrototypeEvent): string {
  const isIB = isInboundType(e.type);
  const cat = TYPE_LABEL[e.type] || (e._bid ? 'Submit Bid Package' : 'Event');
  const name = e.ship || '';
  const bits: string[] = [];
  if (isIB) {
    if (e.type !== 'shipment' && e.po) bits.push('PO ' + e.po);
    const hrs = [e.l1, e.l2, e.l3].map(x => x || 0);
    if (hrs.some(x => x)) bits.push(`L1/L2/L3 ${fmtNum(hrs[0])}/${fmtNum(hrs[1])}/${fmtNum(hrs[2])}h`);
    if (e.pallets != null) bits.push(fmtNum(e.pallets) + ' pal');
  } else if (!e._bid) {
    const tp = truckPalletTotal(e);
    if (tp != null) bits.push(fmtNum(tp) + ' pal');
    if (e.bol) bits.push('BOL ' + e.bol);
    if (Array.isArray(e.truckArcs) && e.truckArcs.length) {
      const ready = e.truckArcs.filter(k => completed.some(c => arcKey(c.ship, c.arc) === k)).length;
      bits.push(`${ready}/${e.truckArcs.length} ARCs ready`);
    }
    if (e.shipped) bits.push('SHIPPED' + (e.shippedAt ? ' ' + e.shippedAt : ''));
  }
  const detail = bits.length ? ` — ${bits.join(' · ')}` : '';
  const color = e._bid
    ? 'var(--bid)'
    : `var(${({ inbound: '--inbound', ib_tent: '--ib-tent', ob_tent: '--ob-tent', ob_sched: '--ob-sched', shipment: '--shipment' } as any)[e.type] || '--txt2'})`;
  return `<div class="pl"><span class="dot" style="background:${color}"></span><b>${cat}:</b> ${name}${detail}</div>`;
}

function openPrint(title: string, bodyHtml: string) {
  const css = `<style>
    body{font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#111;margin:24px;}
    h1{font-size:18px;margin:0 0 2px} .sub{color:#666;font-size:12px;margin-bottom:16px}
    .day{margin-bottom:14px;break-inside:avoid} .day h2{font-size:13px;margin:0 0 4px;padding-bottom:3px;border-bottom:1px solid #ccc}
    .pl{font-size:12px;padding:3px 0;display:flex;align-items:center;gap:7px}
    .dot{width:8px;height:8px;border-radius:50%;display:inline-block;flex:0 0 auto}
    .none{color:#999;font-size:11px;font-style:italic}
    :root{--inbound:#dc2626;--ib-tent:#06b6d4;--ob-tent:#8d7b68;--ob-sched:#2563eb;--bid:#9333ea;--shipment:#16a34a;--txt2:#666}
    table{border-collapse:collapse;width:100%} td{border:1px solid #ddd;vertical-align:top;padding:5px;width:14.28%;height:90px;font-size:10px}
    .dn{font-weight:700;font-size:11px;margin-bottom:3px} .me{margin:2px 0;padding-left:8px;position:relative}
    .me::before{content:"";position:absolute;left:0;top:4px;width:5px;height:5px;border-radius:50%}
    @media print{button{display:none}}
  </style>`;
  const w = window.open('', '_blank');
  if (!w) { alert('Pop-up blocked — allow pop-ups to print.'); return; }
  w.document.write(`<!doctype html><html><head><title>${title}</title>${css}</head><body><h1>ARC Ops — ${title}</h1><div class="sub">Generated ${new Date().toLocaleString()}</div>${bodyHtml}<button onclick="window.print()" style="margin-top:16px;padding:8px 16px">Print</button></body></html>`);
  w.document.close();
}

function printWeek() {
  const start = getNow(); start.setHours(0, 0, 0, 0);
  let body = '';
  for (let i = 0; i < 7; i++) {
    const day = new Date(start); day.setDate(start.getDate() + i);
    const dayEvents = events.filter(e => e.date === iso(day)).slice().sort((a, b) => evRankFor(a) - evRankFor(b));
    const hdr = day.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
    body += `<div class="day"><h2>${hdr}</h2>${dayEvents.length ? dayEvents.map(eventPrintLine).join('') : '<div class="none">No events</div>'}</div>`;
  }
  openPrint(`Week of ${start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`, body);
}

function printMonth() {
  const y = calRef.getFullYear(), m = calRef.getMonth();
  const first = new Date(y, m, 1), startDow = first.getDay(), days = new Date(y, m + 1, 0).getDate();
  let cells = '';
  for (let i = 0; i < startDow; i++) cells += '<td></td>';
  for (let dnum = 1; dnum <= days; dnum++) {
    const day = new Date(y, m, dnum);
    const de = events.filter(e => e.date === iso(day)).slice().sort((a, b) => evRankFor(a) - evRankFor(b));
    const evHtml = de.map(e => {
      const color = e._bid
        ? 'var(--bid)'
        : `var(${({ inbound: '--inbound', ib_tent: '--ib-tent', ob_tent: '--ob-tent', ob_sched: '--ob-sched', shipment: '--shipment' } as any)[e.type] || '--txt2'})`;
      const lbl = (isInboundType(e.type) && e.type !== 'shipment') ? ((e.po && e.po.trim()) || e.ship) : (e.ship || TYPE_LABEL[e.type]);
      return `<div class="me"><span style="position:absolute;left:0;top:4px;width:5px;height:5px;border-radius:50%;background:${color}"></span>${(!isInboundType(e.type) && e.shipped) ? '✓ ' : ''}${lbl || ''}</div>`;
    }).join('');
    cells += `<td><div class="dn">${dnum}</div>${evHtml}</td>`;
    if ((startDow + dnum) % 7 === 0) cells += '</tr><tr>';
  }
  const monthName = first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const body = `<table><tr><th>Sun</th><th>Mon</th><th>Tue</th><th>Wed</th><th>Thu</th><th>Fri</th><th>Sat</th></tr><tr>${cells}</tr></table>`;
  openPrint(monthName, body);
}

$('#printWeekBtn')!.onclick = printWeek;
$('#printMonthBtn')!.onclick = printMonth;
```

### J.12 Auto-restore from localStorage mirror

```typescript
$('#autoRestoreBtn')!.onclick = async () => {
  let raw: string | null;
  try { raw = localStorage.getItem(LS_BACKUP_KEY); } catch (e) { raw = null; }
  if (!raw) {
    alert("No auto-saved snapshot found in this browser yet. Auto-backup happens every time you make a change.");
    return;
  }
  let d: any;
  try { d = JSON.parse(raw); } catch (err) { alert('Auto-backup is corrupt — cannot restore.'); return; }
  const stamp = localStorage.getItem(LS_BACKUP_TS_KEY) || 'unknown';
  const cnt = {
    events: (d.events || []).length,
    posted: ((d.posted?.[1])?.length || 0) + ((d.posted?.[2])?.length || 0) + ((d.posted?.[3])?.length || 0),
    completed: (d.completed || []).length,
    arcPallets: Object.keys(d.arcPallets || {}).length,
  };
  if (!confirm(`Restore from this browser's auto-saved snapshot?\n\nSnapshot taken: ${stamp}\nContents: ${cnt.events} events · ${cnt.posted} posted rows · ${cnt.completed} completed ARCs · ${cnt.arcPallets} ARC pallet entries\n\nThis will REPLACE everything currently in the live database.`)) return;
  events = d.events || [];
  manualInbound = Array.isArray(d.manualInbound) ? d.manualInbound : [];
  posted = d.posted || { 1: [], 2: [], 3: [] };
  completed = Array.isArray(d.completed) ? d.completed : [];
  arcPallets = (d.arcPallets && typeof d.arcPallets === 'object') ? d.arcPallets : {};
  if (typeof d.queueCount === 'number') queueCount = d.queueCount;
  if (d.queueUpdated) queueUpdated = d.queueUpdated;
  if (typeof d.dockPallets === 'number') dockPallets = d.dockPallets;
  if (d.dockUpdated) dockUpdated = d.dockUpdated;
  renderAll();
  await db.flushSaves();
  alert('Auto-restore complete.');
};
```

### J.13 Snapshots UI (list + restore)

```typescript
$('#snapshotsBtn')!.onclick = async () => {
  $('#snapList')!.innerHTML = 'Loading…';
  $('#snapOverlay')!.classList.add('on');
  let snaps: any[];
  try { snaps = await db.listSnapshots(50); }
  catch (e: any) {
    $('#snapList')!.innerHTML = '<div style="color:var(--danger)">Failed to load snapshots: ' + (e && e.message || e) + '</div>';
    return;
  }
  if (!snaps.length) {
    $('#snapList')!.innerHTML = '<div style="color:var(--txt3);padding:14px;text-align:center">No snapshots yet. The first server snapshot fires within 30 minutes of deployment.</div>';
    return;
  }
  $('#snapList')!.innerHTML = snaps.map(s => {
    const d = new Date(s.created_at);
    const when = d.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const ago = Math.round((Date.now() - d.getTime()) / 60000);
    const agoTxt = ago < 60 ? `${ago} min ago` : ago < 1440 ? `${Math.round(ago / 60)} h ago` : `${Math.round(ago / 1440)} d ago`;
    return `<div style="display:flex;align-items:center;justify-content:space-between;padding:8px 10px;border-bottom:0.5px solid var(--line)">
      <div>
        <div style="font-weight:500;font-size:13px">${when}</div>
        <div style="font-size:11px;color:var(--txt3)">${agoTxt} · ${s.counts.events} events · ${s.counts.posted} posted · ${s.counts.completed} completed · ${s.counts.arc_pallets} pallets · ${s.counts.manual} manual</div>
      </div>
      <button class="act" data-snap-id="${s.id}" style="font-size:11px;padding:5px 11px;background:var(--accent);border-color:var(--accent);color:#fff">Restore</button>
    </div>`;
  }).join('');
};

$('#snapClose')!.onclick = () => $('#snapOverlay')!.classList.remove('on');

$('#snapList')!.addEventListener('click', async (e: any) => {
  const btn = e.target.closest('[data-snap-id]'); if (!btn) return;
  const id = Number(btn.dataset.snapId);
  if (!confirm(`Restore the WHOLE app from this snapshot?\n\nThis REPLACES current data with whatever was in the snapshot. Other open browsers will sync to the restored state within a second.\n\nClick OK to proceed.`)) return;
  btn.textContent = 'Restoring…'; btn.disabled = true;
  try {
    await db.restoreFromSnapshot(id);
    alert('Restored. The page will reload to load the snapshot data.');
    location.reload();
  } catch (err: any) {
    alert('Restore failed: ' + (err && err.message || err));
    btn.textContent = 'Restore';
    btn.disabled = false;
  }
});
```

### J.14 Reset button

```typescript
$('#resetBtn')!.onclick = async () => {
  if (confirm('Clear all saved data and reload the original demo data? This cannot be undone.')) {
    try { await db.resetAll(); } catch (e) {}
    location.reload();
  }
};
```

---

## Appendix K — Complete `lib/db.ts` public API (verbatim signatures)

Copy-paste directly; the surgical write pattern is what makes multi-user safety work. Every non-Reset, non-Import mutation must go through these — never a full-state save.

```typescript
// ===== Load =====
export async function loadAll(): Promise<PrototypeState>;

// ===== Sync gates =====
export function isSyncBusy(): boolean;
export function isReadyToWrite(): boolean;
export function markLoadSucceeded(): void;
export function getSessionId(): string;

// ===== Events (surgical) =====
export async function upsertEvent(e: PrototypeEvent, sortOrder?: number): Promise<void>;
export async function upsertEvents(events: PrototypeEvent[]): Promise<void>;
export async function deleteEvent(id: number): Promise<void>;

// ===== Manual inbound (surgical) =====
export async function upsertManualInbound(m: ManualInbound, sortOrder?: number): Promise<void>;
export async function deleteManualInbound(id: number): Promise<void>;
export async function setManualInboundOrder(orderedIds: number[]): Promise<void>;

// ===== Posted rows (surgical) =====
export async function upsertPostedRow(line: 1 | 2 | 3, r: PostedRow, sortOrder: number): Promise<void>;
export async function deletePostedRow(id: string): Promise<void>;
export async function deletePostedRowsByArc(ship: string, arc: string): Promise<void>;
export async function setPostedRowOrder(line: 1 | 2 | 3, orderedIds: string[]): Promise<void>;
export async function renamePostedArc(oldShip: string, oldArc: string, newShip: string, newArc: string): Promise<void>;

// ===== Arc pallets (surgical) =====
export async function setArcPalletsCount(arcKey: string, pallets: number): Promise<void>;
export async function deleteArcPalletsByKey(arcKey: string): Promise<void>;

// ===== Completed ARCs (surgical) =====
export async function addCompleted(c: CompletedArc, sortOrder: number): Promise<number>;
export async function updateCompletedShipped(dbId: number, shipped: boolean, shippedAt: string | null): Promise<void>;
export async function deleteCompleted(dbId: number): Promise<void>;
export async function renameCompletedArc(oldShip: string, oldArc: string, newShip: string, newArc: string, newArcK: string): Promise<void>;

// ===== App state =====
export async function setAppStateFields(partial: {
  queueCount?: number;
  queueUpdated?: string | null;
  dockPallets?: number;
  dockUpdated?: string | null;
}): Promise<void>;

// ===== Full-state operations (Import / Reset / Restore ONLY) =====
export async function saveAll(state: Omit<PrototypeState, 'dataUpdatedAt'>): Promise<void>;
export async function flushSaves(): Promise<void>;
export async function resetAll(replaceWith?: Partial<PrototypeState>): Promise<void>;

// ===== Snapshots =====
export async function listSnapshots(limit?: number): Promise<Array<{
  id: number;
  created_at: string;
  source: string;
  counts: Record<string, number>;
}>>;
export async function getSnapshot(id: number): Promise<SnapshotRow | null>;
export async function restoreFromSnapshot(id: number): Promise<void>;

// ===== Realtime (DISABLED — reference only, do not call in rebuild) =====
export function subscribeToChanges(onChange: () => void): () => void;
```

Behavioral notes on the surgical writes:

- Every surgical write dispatches a `window.Event('arc-ops-state-changed')` after success. The client uses that to mirror the current in-memory state into `localStorage`.
- `upsertEvent` uses `onConflict: 'id'` — safe to call whether the event exists or not.
- `deleteEvent(id)` only fires when a user explicitly deletes an event OR the bid marker is being retracted. Never on a save side-effect.
- `renamePostedArc` and `renameCompletedArc` are surgical — they `update(...).eq('ship', oldShip).eq('arc', oldArc)`. This preserves all other row data. Never delete-then-insert on rename.
- `deletePostedRowsByArc(ship, arc)` fires only during the completion cascade (§9.6 of the main spec).

---

## Appendix L — Example data (concrete rows)

Copy-paste-ready examples showing exactly what each row looks like.

### L.1 An `inbound` calendar event

```json
{
  "id": 1780427051437,
  "type": "inbound",
  "date": "2026-06-19",
  "ship": "Black Panther",
  "po": "EA 763",
  "l1": 4.38,
  "l2": 15.9,
  "l3": 3.26,
  "pallets": 22,
  "weight": 12400,
  "bol": null,
  "truck_arcs": [],
  "shipped": false,
  "shipped_at": null,
  "notes": null,
  "completed": false,
  "linked_from": null,
  "is_bid": false,
  "sort_order": 0
}
```

### L.2 An `ob_sched` truck event with truck_arcs

```json
{
  "id": 1782146587612,
  "type": "ob_sched",
  "date": "2026-06-24",
  "ship": "T2",
  "po": null,
  "l1": null, "l2": null, "l3": null,
  "pallets": 29.5,
  "weight": 27400,
  "bol": "BOL-1029",
  "truck_arcs": ["Hawkeye|ORF2", "Torch|ORF2", "Quicksilver|AVP1"],
  "shipped": true,
  "shipped_at": "6/24/2026, 3:12:04 PM",
  "notes": "Morning departure",
  "completed": false,
  "linked_from": null,
  "is_bid": false,
  "sort_order": 3
}
```

### L.3 The auto bid marker

```json
{
  "id": -1,
  "type": "ob_tent",
  "date": "2026-06-27",
  "ship": "Submit Bid Package",
  "is_bid": true
}
```

All other fields null/defaults.

### L.4 A posted_row

```json
{
  "id": "p1781799768973",
  "line": 1,
  "ship": "She-Ra",
  "arc": "AVP1",
  "hrs": 3.08,
  "done": false,
  "sort_order": 4
}
```

### L.5 A completed_arc with snapshot

```json
{
  "id": 140816,
  "ship": "Quicksilver",
  "arc": "IND9",
  "arc_k": "Quicksilver|IND9",
  "completed_at": "6/23/2026, 11:25:31 AM",
  "shipped": false,
  "shipped_at": null,
  "rows_snapshot": [
    { "line": 1, "id": "p1781799768973", "ship": "Quicksilver", "arc": "IND9", "hrs": 0.42 },
    { "line": 2, "id": "p1781799802441", "ship": "Quicksilver", "arc": "IND9", "hrs": 1.35 },
    { "line": 3, "id": "p1781799837108", "ship": "Quicksilver", "arc": "IND9", "hrs": 0.98 }
  ],
  "sort_order": 12
}
```

### L.6 An arc_pallets row

```json
{ "arc_key": "Mr Fantastic|SMF3", "pallets": 8.16 }
```

### L.7 A manual_inbound row

```json
{
  "id": 102,
  "ship": "Knuckles",
  "po": "EA 758",
  "l1": 4.81, "l2": 15.03, "l3": 2.01,
  "pallets": 18,
  "weight": 12400,
  "completed": false,
  "sort_order": 1
}
```

### L.8 A backup / export file (top-level shape)

```json
{
  "version": 2,
  "exportedAt": "2026-06-24T22:50:08.320Z",
  "events": [ /* array of PrototypeEvent (camelCase) */ ],
  "manualInbound": [ /* array of ManualInbound */ ],
  "posted": {
    "1": [ /* array of PostedRow */ ],
    "2": [ /* array of PostedRow */ ],
    "3": [ /* array of PostedRow */ ]
  },
  "completed": [ /* array of CompletedArc */ ],
  "arcPallets": {
    "Mr Fantastic|SMF3": 8.16,
    "Invisible Woman|SBD1": 6.71
  },
  "queueCount": 14,
  "queueUpdated": "6/24/2026, 3:12:04 PM",
  "dockPallets": 6.86,
  "dockUpdated": "6/24/2026, 3:12:04 PM"
}
```

**Same shape** is used for: Export button output, Import file input, Auto-restore localStorage payload. The `snapshots.payload` uses the DB-row shape (snake_case) instead — see §13.1 for that.

---

## Appendix M — Version log (from source)

Constants baked into the source for deploy tracking. Header shows the build stamp so users can hard-refresh to catch stale JS.

```typescript
const BUILD_VERSION = '2026-06-18-v9-no-realtime';
```

---

## Appendix N — Confirm dialogs (exact strings)

The exact `confirm()` and `alert()` copy the source uses. Preserve the wording — users have learned to trust specific phrasings.

### N.1 Reset
> `Clear all saved data and reload the original demo data? This cannot be undone.`

### N.2 Import — normal path
> `Replace ALL current data with the contents of this file? Your current data will be overwritten (export first if you want to keep it).`

### N.3 Import — empty backup guard
> `⚠ This backup file is EMPTY (0 events, 0 posted rows, 0 completed ARCs).\n\nImporting it will WIPE your current data:\n  • ${N} events\n  • ${N} posted rows\n  • ${N} completed ARCs\n\nClick OK only if you really want to wipe everything.`

### N.4 Import — invalid file
> `This does not look like an ARC Ops backup file — import cancelled. Nothing was changed.`
> `That file is not valid JSON — import cancelled.`

### N.5 Auto-restore
> `Restore from this browser's auto-saved snapshot?\n\nSnapshot taken: ${stamp}\nContents: ${N} events · ${N} posted rows · ${N} completed ARCs · ${N} ARC pallet entries\n\nThis will REPLACE everything currently in the live database.`

### N.6 Snapshot restore
> `Restore the WHOLE app from this snapshot?\n\nThis REPLACES current data with whatever was in the snapshot. Other open browsers will sync to the restored state within a second.\n\nClick OK to proceed.`

### N.7 Post-import confirmations
> `Import complete.`
> `Auto-restore complete.`
> `Restored. The page will reload to load the snapshot data.`

### N.8 Popup blocked (print)
> `Pop-up blocked — allow pop-ups to print.`

---

## Appendix O — File layout summary (final)

Drop these files into the host app at these paths. Update imports as needed.

```
app/
  layout.tsx                        (§Appendix H)
  page.tsx                          (§Appendix H)
  globals.css                       (§Appendix A)

lib/calendar/
  types.ts                          (§Appendix C)
  supabase.ts                       (§Appendix D)
  schedule.ts                       (§Appendix E)
  projection.ts                     (§Appendix F)
  pallet.ts                         (§Appendix G)
  db.ts                             (§Appendix K — implement bodies to match)
  prototype-body.ts                 (§Appendix I)
  prototype.ts                      (§Appendix J — plus render functions the agent writes to spec)

supabase/
  01_schema.sql                     (§Appendix B — schema portion)
  02_pgcron.sql                     (§Appendix B — pg_cron portion)

.env.example
  NEXT_PUBLIC_SUPABASE_URL=
  NEXT_PUBLIC_SUPABASE_ANON_KEY=
  SUPABASE_SERVICE_ROLE_KEY=        # seed / restore scripts only

scripts/
  seed-from-backup.ts               # loads a JSON export into fresh DB (uses service-role key)
```

---

## Appendix P — Production `take_snapshot()` (verbatim, more defensive than Appendix B's version)

The pg_cron block in Appendix B is the minimal working version. In production the source app uses a defensive wrapper: dedupe against the last snapshot, refuse to snapshot an empty DB when prior non-empty snapshots exist, and prune older than 7 days inside the same call. Prefer this over Appendix B's version for real deployments.

Save as `supabase/02_pgcron_snapshots.sql`:

```sql
create extension if not exists pg_cron with schema extensions;

create or replace function take_snapshot() returns void as $fn$
declare
  total int;
begin
  -- dedupe: skip if a snapshot was taken in the last 5 minutes
  if exists (select 1 from snapshots where created_at > now() - interval '5 minutes') then
    return;
  end if;

  -- mass check: if EVERYTHING is empty AND there are prior non-empty snapshots, skip.
  -- Protects against a catastrophic wipe silently overwriting the last known good snapshot.
  select
    (select count(*) from events)         +
    (select count(*) from posted_rows)    +
    (select count(*) from completed_arcs) +
    (select count(*) from arc_pallets)    +
    (select count(*) from manual_inbound)
  into total;
  if total = 0 and exists (select 1 from snapshots) then
    return;
  end if;

  insert into snapshots (source, payload)
  values (
    'cron',
    jsonb_build_object(
      'capturedAt',     now()::text,
      'events',         coalesce((select jsonb_agg(to_jsonb(events))         from events),         '[]'::jsonb),
      'manual_inbound', coalesce((select jsonb_agg(to_jsonb(manual_inbound)) from manual_inbound), '[]'::jsonb),
      'posted_rows',    coalesce((select jsonb_agg(to_jsonb(posted_rows))    from posted_rows),    '[]'::jsonb),
      'arc_pallets',    coalesce((select jsonb_agg(to_jsonb(arc_pallets))    from arc_pallets),    '[]'::jsonb),
      'completed_arcs', coalesce((select jsonb_agg(to_jsonb(completed_arcs)) from completed_arcs), '[]'::jsonb),
      'app_state',      (select to_jsonb(app_state) from app_state where id = 1)
    )
  );

  delete from snapshots where created_at < now() - interval '7 days';
end;
$fn$ language plpgsql security definer;

select cron.schedule('arc-ops-snapshot', '*/30 * * * *', 'select take_snapshot()');
select take_snapshot();  -- fire once immediately to seed
```

Companion installer (run once from a workstation with `SUPABASE_DB_PASSWORD` env, avoids having to paste SQL in the dashboard). Save as `scripts/setup-pgcron-snapshots.ts`:

```ts
import pg from 'pg';
import fs from 'fs';
import path from 'path';

(async () => {
  const c = new pg.Client({
    connectionString: `postgres://postgres.YOUR-PROJECT:${encodeURIComponent(process.env.SUPABASE_DB_PASSWORD!)}@aws-1-us-west-2.pooler.supabase.com:5432/postgres`,
  });
  await c.connect();
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', '02_pgcron_snapshots.sql'), 'utf8');
  await c.query(sql);
  const cnt = await c.query('select count(*) from snapshots');
  console.log('snapshots in table now:', cnt.rows[0].count);
  await c.end();
})();
```

---

## Appendix Q — Vitest test skeletons (mirror the three source test files)

Three passing test files from the source. Copy verbatim into `tests/`; they only depend on the pure modules (`schedule.ts`, `projection.ts`, `pallet.ts`) so they run without Supabase.

**`tests/schedule.test.ts`:**
```ts
import { describe, it, expect } from 'vitest';
import { calcFinish, advanceWithinDay, SCHEDULE, M } from '@/lib/calendar/schedule';

describe('advanceWithinDay', () => {
  it('finishes work within one segment (Mon morning, 30 min work)', () => {
    const { finishedMin, remainingWork } = advanceWithinDay(SCHEDULE[1], M(7, 30), 30);
    expect(finishedMin).toBe(M(8, 0));
    expect(remainingWork).toBe(0);
  });
  it('carries work across a break', () => {
    const { finishedMin } = advanceWithinDay(SCHEDULE[1], M(8, 0), 40);
    // 20 min pre-break (08:00–08:20) + 10 min break skip + 20 min post-break (08:30–08:50)
    expect(finishedMin).toBe(M(8, 50));
  });
  it('returns null finish + remaining work when day ends first', () => {
    const { finishedMin, remainingWork } = advanceWithinDay(SCHEDULE[1], M(15, 30), 60);
    expect(finishedMin).toBeNull();
    expect(remainingWork).toBeGreaterThan(0);
  });
});

describe('calcFinish', () => {
  it('finishes 0 hours immediately', () => {
    const now = new Date('2026-06-15T08:00:00');
    const r = calcFinish(now, 0);
    expect(r.label).toBe('Complete');
    expect(r.daysOut).toBe(0);
  });
  it('walks Fri afternoon → Mon and never lands on a weekend day', () => {
    const now = new Date('2026-06-19T15:00:00');  // Friday
    const r = calcFinish(now, 20);
    expect(r.finish).not.toBeNull();
    expect(r.finish!.getDay()).not.toBe(0);
    expect(r.finish!.getDay()).not.toBe(6);
  });
});
```

**`tests/pallet-lifecycle.test.ts`:**
```ts
import { describe, it, expect } from 'vitest';
import { floorPalletSum, committedPalletSum, mergePallets, arcKey } from '@/lib/calendar/pallet';

describe('arcKey', () => {
  it('trims and joins with a pipe', () => {
    expect(arcKey('  Storm ', ' AVP1 ')).toBe('Storm|AVP1');
  });
});

describe('floorPalletSum', () => {
  const pal = { 'Storm|AVP1': 5, 'She-Ra|SCK4': 3.5 };
  it('ignores shipped ARCs', () => {
    const completed = [
      { ship: 'Storm', arc: 'AVP1', shipped: false },
      { ship: 'She-Ra', arc: 'SCK4', shipped: true },
    ];
    expect(floorPalletSum(completed, pal, [])).toBe(5);
  });
  it('excludes ARCs on unshipped trucks (they become committed instead)', () => {
    const completed = [{ ship: 'Storm', arc: 'AVP1', shipped: false }];
    const events = [{ truckArcs: ['Storm|AVP1'], shipped: false }];
    expect(floorPalletSum(completed, pal, events)).toBe(0);
    expect(committedPalletSum(completed, pal, events)).toBe(5);
  });
});

describe('mergePallets (rename cascade)', () => {
  it('sums onto the new key and removes the old', () => {
    const p: Record<string, number> = { 'A|X': 3, 'B|X': 2 };
    mergePallets(p, 'A|X', 'B|X');
    expect(p['B|X']).toBe(5);
    expect(p['A|X']).toBeUndefined();
  });
});
```

**`tests/bid-marker.test.ts`:**
```ts
import { describe, it, expect } from 'vitest';
import { computeBidProjection } from '@/lib/calendar/projection';

describe('computeBidProjection', () => {
  const now = new Date('2026-06-15T08:00:00');
  it('bids today when dock already over threshold', () => {
    const r = computeBidProjection(65, [], now, 60, 7);
    expect(r.bidDay?.toDateString()).toBe(now.toDateString());
  });
  it('returns null bidDay when threshold never reached', () => {
    const finish = new Date(now); finish.setDate(finish.getDate() + 2);
    const r = computeBidProjection(30, [{ finish, pallets: 10 }], now, 60, 7);
    expect(r.bidDay).toBeNull();
    expect(r.total).toBe(10);
    expect(r.combined).toBe(40);
  });
  it('bidDay = the day the running total first strictly exceeds threshold', () => {
    const d1 = new Date(now); d1.setDate(d1.getDate() + 1);
    const d3 = new Date(now); d3.setDate(d3.getDate() + 3);
    const r = computeBidProjection(45, [
      { finish: d1, pallets: 8 },
      { finish: d3, pallets: 10 },
    ], now, 60, 7);
    expect(r.bidDay?.toDateString()).toBe(d3.toDateString());
  });
});
```

---

## Appendix R — Project scaffold files (verbatim)

**`package.json`:**
```json
{
  "name": "arc-ops-calendar",
  "version": "1.0.0",
  "private": true,
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "start": "next start",
    "test": "vitest run",
    "test:watch": "vitest",
    "seed": "tsx scripts/seed-from-backup.ts",
    "pgcron:setup": "tsx scripts/setup-pgcron-snapshots.ts"
  },
  "dependencies": {
    "next": "^15.0.0",
    "react": "^18.3.1",
    "react-dom": "^18.3.1",
    "@supabase/supabase-js": "^2.45.0"
  },
  "devDependencies": {
    "typescript": "^5.5.0",
    "@types/react": "^18.3.0",
    "@types/react-dom": "^18.3.0",
    "@types/node": "^20.0.0",
    "vitest": "^2.0.0",
    "jsdom": "^25.0.0",
    "tsx": "^4.0.0",
    "pg": "^8.11.0",
    "@types/pg": "^8.11.0"
  }
}
```

**`.env.example`:**
```
# Supabase — client + server
NEXT_PUBLIC_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJ...

# Server-only. For scripts/seed-from-backup.ts and scripts/setup-pgcron-snapshots.ts.
# NEVER import into client code. NEVER prefix with NEXT_PUBLIC_.
SUPABASE_SERVICE_ROLE_KEY=eyJ...

# Direct Postgres connection (for pg_cron installer). Session pooler URL from
# Supabase → Project Settings → Database → Connection string.
SUPABASE_DB_PASSWORD=your-db-password
```

**`next.config.ts`:**
```ts
import type { NextConfig } from 'next';
const nextConfig: NextConfig = { reactStrictMode: true };
export default nextConfig;
```

**`tsconfig.json`:**
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["dom", "dom.iterable", "esnext"],
    "allowJs": false,
    "skipLibCheck": true,
    "strict": true,
    "noEmit": true,
    "esModuleInterop": true,
    "module": "esnext",
    "moduleResolution": "bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "jsx": "preserve",
    "incremental": true,
    "plugins": [{ "name": "next" }],
    "paths": { "@/*": ["./*"] }
  },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
  "exclude": ["node_modules"]
}
```

**`vitest.config.ts`:**
```ts
import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: { environment: 'jsdom', globals: true },
});
```

---

## Appendix S — Integration Checklist (READ THIS FIRST if you're integrating into an existing repo)

The rest of this document assumes a fresh project. This appendix handles two realistic scenarios: (1) starting from scratch, and (2) integrating the calendar into an existing Next.js + Supabase + Vercel app on GitHub. Do **Step 0** in both scenarios.

### Step 0 — Preflight (both scenarios)

Before writing any code, verify these facts about the host environment. Get concrete answers on each. If any answer is "not sure," pause and ask the owner.

- [ ] **Next.js version:** 14 or 15? App Router or Pages Router? (Spec assumes App Router; Pages Router requires adapting Appendix H.)
- [ ] **React version:** 18.x or 19.x? (Spec targets 18; 19 works but Strict Mode double-mount behavior is stricter.)
- [ ] **Package manager:** npm, pnpm, yarn, or bun? (Vercel auto-detects from lockfile; use whichever matches the existing repo.)
- [ ] **Supabase project:** Fresh, or an existing project already in use?
- [ ] **Vercel project:** Fresh, or an existing project already deployed?
- [ ] **CSS strategy:** Does the host app use Tailwind, CSS Modules, styled-components, or plain CSS? (Answer changes how Appendix A is applied — see §S.3.)
- [ ] **Existing DOM IDs / global CSS classes:** Does the host app use any of these IDs anywhere? `#app #tabs #roleToggle #calGrid #calFilters #calSearch #dockSummary #postedTbl #arcPalTbl #completedTbl #inboundTbl #evOverlay #evViewOverlay #inOverlay #snapOverlay #importFile` — collision here breaks event wiring.
- [ ] **Existing Supabase tables:** Does the host app already have a table called `events`, `posted_rows`, `snapshots`, `app_state`, `manual_inbound`, `arc_pallets`, or `completed_arcs`? (Collision here breaks the schema.)
- [ ] **Existing Supabase realtime subscriptions:** Does anything else in the host app use Supabase realtime? (Spec disables realtime globally — will affect any other subscription.)
- [ ] **Existing auth model:** Is the host app already gated by Supabase Auth? (Spec is auth-open; wire the host auth around it if needed — see §S.7.)
- [ ] **Route path:** Where will the calendar mount? `/`, `/calendar`, `/ops`, or embedded inside an existing layout?

Only after every checkbox has a concrete answer do you proceed.

### Step 1 (Scenario A) — Fresh project

If starting from scratch:

1. `npx create-next-app@latest arc-ops-calendar --typescript --app --no-tailwind --no-eslint --no-src-dir --import-alias "@/*"`
2. Overwrite `package.json`, `tsconfig.json`, `next.config.ts`, `vitest.config.ts`, `.env.example` with Appendix R contents.
3. `pnpm install` (or `npm install`).
4. Create Supabase project. Copy `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_PASSWORD` into `.env.local`.
5. Apply Appendix B (schema + RLS) directly against the new project (one-time bootstrap, before any migration history exists).
6. Paste Appendix P (pg_cron function + schedule) and run. If it errors on `create extension pg_cron`, go to Supabase Dashboard → Database → Extensions → enable `pg_cron` manually, then re-run just the function + schedule portion.
7. Drop Appendix files A, C, D, E, F, G, H, I, K into the tree per Appendix O.
8. Write render functions per behavioral spec §3–§11.
9. Copy Appendix Q into `tests/`. Run `pnpm test`. All 3 files must pass **before** wiring UI.
10. `pnpm build`. Fix any TypeScript errors.
11. Push to GitHub. Import repo into Vercel. Add all 4 env vars (see §S.6).
12. Deploy. Test acceptance criteria §22 in the live URL.

### Step 1 (Scenario B) — Integrate into existing GitHub repo

If the coworker's repo already exists:

1. **Branch off main** before touching anything: `git checkout -b feat/arc-ops-calendar`. Never integrate on main directly.
2. **Add dependencies** (only if not already present): `@supabase/supabase-js`. Everything else (Next, React, TypeScript) is likely already there.
3. **Add dev dependencies** (only if not already present): `vitest`, `jsdom`, `tsx`, `pg`, `@types/pg`.
4. **Do NOT overwrite** `package.json`, `tsconfig.json`, `next.config.ts`, or `vitest.config.ts` if they already exist. Merge in additions manually.
5. **Do NOT overwrite** `app/globals.css`. See §S.3 for how to scope the calendar CSS instead.
6. **Do NOT overwrite** `app/layout.tsx` if it exists. Mount the calendar under a subroute — see §S.5.
7. **Namespace all lib files** under `lib/calendar/` (not `lib/` at the top level). This prevents future collisions with the host app's `lib/`.
8. **Rename `initApp`** to `initArcOpsCalendar` (and update the `page.tsx` import) so the host app's `initApp` (if any) isn't clobbered.
9. **Env vars:** if the host app already uses `NEXT_PUBLIC_SUPABASE_URL` / `_ANON_KEY`, verify they point to the SAME Supabase project you'll use for the calendar. If they point to a different project, you have two choices: point the calendar at the existing one (§S.4 for schema-collision handling), or add a second Supabase client under a different env-var name (e.g., `NEXT_PUBLIC_ARCOPS_SUPABASE_URL`).
10. Follow Scenario A steps 5–9 for schema, tests, and build.
11. Open a **draft PR** on GitHub before merging. Vercel will spin up a Preview deployment automatically — verify acceptance criteria §22 against the Preview URL, not Production.
12. Once Preview passes, mark PR ready. After merge, verify Production deployment.

### §S.2 — Handling DOM ID collisions

If the host app already uses any of the IDs listed in Step 0, do this:

1. In `lib/calendar/prototype-body.ts`, prefix EVERY `id="…"` and matching selector with `arc-`. E.g., `id="tabs"` → `id="arc-tabs"`, `#tabs` → `#arc-tabs`.
2. In `lib/calendar/calendar.ts`, prefix every `document.querySelector('#…')` the same way.
3. Same for `class="…"` — scope everything under a wrapper class. Change the top-level `<div class="wrap" id="app">` to `<div class="arc-ops wrap" id="arc-app">`, and prefix EVERY CSS selector in Appendix A with `.arc-ops` (see §S.3).

Do this even if collisions aren't confirmed. Namespacing costs nothing and prevents future breakage.

### §S.3 — Handling CSS collisions

Appendix A defines `:root` variables and applies rules directly to `body`. In an existing app, both will clobber existing styles. To scope:

1. Wrap the entire `PROTOTYPE_BODY_HTML` in `<div class="arc-ops">…</div>`.
2. Move Appendix A into a scoped file `app/calendar/calendar.css` (not `globals.css`).
3. Prefix EVERY selector in the file with `.arc-ops`. Examples:
   - `:root { --bg: #0f1115; … }` → `.arc-ops { --bg: #0f1115; … }`
   - `body { background: var(--bg); … }` → `.arc-ops { background: var(--bg); … }`
   - `.cell { … }` → `.arc-ops .cell { … }`
   - `.ev.inbound { … }` → `.arc-ops .ev.inbound { … }`
   - Global `*` reset (`*{box-sizing:border-box;…}`) → `.arc-ops *{box-sizing:border-box;…}` — but do NOT reset margin/padding globally on `.arc-ops *` since the host app may have children inside the calendar wrapper. Instead: apply only to elements within `.arc-ops` that this app renders. Safest: drop the `*` reset entirely and rely on per-element resets.
4. Import the scoped file only in the calendar route: `import '@/app/calendar/calendar.css';` inside `app/calendar/page.tsx`.

If the host app uses **Tailwind**, do NOT try to convert the CSS to Tailwind classes — it's too much surface area. Keep the scoped `.arc-ops` CSS file separate. Tailwind and vanilla CSS coexist fine.

### §S.4 — Handling Supabase schema collisions

If the host app's Supabase project already has a table called `events` (or any other name from Appendix B):

**Option 1 (recommended): use a separate Supabase schema.**

1. Run directly against the database: `create schema arc_ops;`
2. In Appendix B, prefix every `create table` and `alter table` with `arc_ops.`. E.g., `create table arc_ops.events (…)`.
3. In every `sb.from('events')` call in `lib/calendar/db.ts`, change to `sb.schema('arc_ops').from('events')`. The `@supabase/supabase-js` client supports named schemas out of the box.
4. RLS policies work the same way — just qualify the table names.
5. pg_cron function: qualify all table refs (`arc_ops.events`, etc.) inside `take_snapshot()`.

**Option 2 (fallback): rename all tables.**

1. In Appendix B, rename every table to have an `arcops_` prefix: `arcops_events`, `arcops_posted_rows`, etc.
2. Update every `sb.from('…')` call in `lib/calendar/db.ts` to match.
3. Update the pg_cron function.

**Option 3 (nuclear): use a second Supabase project entirely.**

1. Create a second Supabase project.
2. Store its URL/keys under different env-var names (e.g., `NEXT_PUBLIC_ARCOPS_SUPABASE_URL`).
3. In `lib/calendar/supabase.ts`, create a second client instance that reads those env vars.
4. Zero collision risk. Two separate connection pools. Slightly higher cost.

### §S.5 — Route mounting patterns

Depending on where the calendar should live:

- **Full-page at `/calendar`** — copy Appendix H `page.tsx` into `app/calendar/page.tsx` verbatim. Uses the host `app/layout.tsx`.
- **Under a section, e.g., `/ops/calendar`** — nest the file: `app/ops/calendar/page.tsx`.
- **Embedded inside an existing layout with sidebar/header** — same file, but wrap the `PROTOTYPE_BODY_HTML` in whatever container fits. The `<div class="wrap">` from Appendix I is already width-capped at 1280px, so it plays nicely inside a centered container.
- **As the app root at `/`** — copy into `app/page.tsx`. Only if the host app has no other landing page.

### §S.6 — Vercel env vars checklist

The single most common cause of "it works locally but not deployed" is missing env vars on Vercel. Set ALL of these in **Vercel Dashboard → Project → Settings → Environment Variables**:

| Variable                         | Scope: Production | Scope: Preview | Scope: Development |
|----------------------------------|-------------------|----------------|---------------------|
| `NEXT_PUBLIC_SUPABASE_URL`       | ✅ | ✅ | ✅ |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY`  | ✅ | ✅ | ✅ |
| `SUPABASE_SERVICE_ROLE_KEY`      | ❌ (only if server functions need it) | ❌ | ❌ (in `.env.local` only) |
| `SUPABASE_DB_PASSWORD`           | ❌ (not needed at runtime) | ❌ | ❌ (in `.env.local` only) |

**Notes:**
- Preview needs the SAME env vars as Production — PR builds fail silently if you skip this.
- Do NOT put `SUPABASE_SERVICE_ROLE_KEY` on any Vercel scope unless a server route imports it. It's for admin scripts only. Leaking it to the browser breaks security.
- After adding vars, **redeploy** — Vercel does not automatically rebuild on env-var changes.

### §S.7 — Optional: layering host-app auth on top

The spec is auth-open (RLS = all pass, admin/viewer is client-side honor). If the host wants server-gated writes:

1. **Do NOT change RLS.** Leave it open. If you tighten RLS to require a JWT, every anon-key call breaks.
2. Instead, gate the CLIENT calls. In each surgical write function in `lib/calendar/db.ts`, add a top-level check:
   ```ts
   const session = await getHostAppSession(); // whatever the host uses
   if (!session?.user?.roles?.includes('arc-ops-editor')) return;
   ```
3. Or wrap the entire `initArcOpsCalendar` in a role check: don't render the admin UI at all if the user isn't authorized.

Server-gated RLS is possible too but requires a full rewrite of the DB layer to send authenticated Supabase clients — not recommended unless the host team explicitly wants it.

### §S.8 — Vercel-specific gotchas

- **Node version:** Vercel defaults to Node 24.x. Next 15 supports 18.17+, so 24 is fine. If the host app has an `.nvmrc` or `"engines"` in package.json, keep it — don't force a version change.
- **Build command:** Vercel auto-detects `next build`. If the host app has a custom build command, use that; don't override.
- **Output directory:** Vercel auto-detects `.next`. Do not set manually.
- **Framework preset:** Next.js. Confirmed by lockfile.
- **Preview deployments:** Every PR gets a Preview URL. Use this to test §22 acceptance criteria before merging.
- **Deploy hooks:** Not needed. Push-to-branch triggers builds automatically.

### §S.9 — GitHub PR workflow

Recommended flow for the coworker:

1. `git checkout -b feat/arc-ops-calendar`
2. Implement Scenario B steps.
3. `pnpm test` locally — all 3 test files pass.
4. `pnpm build` locally — clean TypeScript build.
5. `git push -u origin feat/arc-ops-calendar`
6. Open a draft PR against main.
7. Vercel auto-deploys a Preview URL. Check the deployment logs — if build fails, fix and push again.
8. On Preview URL, walk through §22 acceptance criteria manually.
9. If all pass, mark PR ready for review.
10. After merge, Vercel auto-deploys to Production. Verify §22 once more against Production URL.
11. If Production breaks after merge: use Vercel Dashboard → Deployments → Rollback to the last known good deployment while diagnosing.

### §S.10 — Rollback / recovery

If something goes wrong after deploy:

- **Rollback the Vercel deployment** — Vercel Dashboard → Deployments → previous successful deploy → Promote. Instant.
- **Rollback the database** — use the Snapshots UI (Appendix L) to restore to a snapshot from before the deploy. Or run directly against the database: `select restore_from_snapshot((select id from snapshots order by created_at desc limit 1 offset N))` where N is how many snapshots back you want.
- **Rollback the schema** — DO NOT casually `drop table events`. Instead, revert the schema migration in a new SQL file that reverses only the specific changes.

### §S.11 — Final integration verification

After everything's wired up but before declaring "done":

- [ ] Open Preview URL in a fresh incognito window (no localStorage state). Confirm calendar loads with empty state.
- [ ] Add an event as admin. Refresh the page. Verify it persists (came from Supabase, not localStorage).
- [ ] Open Preview URL in a SECOND incognito window. Verify the event appears within 10 seconds (poll worked).
- [ ] Edit an event in window 1. Verify window 2 catches up within 10 seconds.
- [ ] Delete the event in window 1. Verify window 2 catches up.
- [ ] Take a manual snapshot (via any workflow you have). Restore it. Verify all state comes back.
- [ ] Check Supabase logs → SQL for any errors during the above. If clean, integration is stable.
- [ ] Check Vercel deployment logs → no errors, no warnings about missing env vars.
- [ ] Open browser DevTools → Network tab → verify no failed requests to Supabase.
- [ ] Open browser DevTools → Console tab → verify no red errors.

If all 10 pass, you're integrated cleanly. Ship it.

---

## Appendix T — Render functions + event handlers (verbatim, no gaps)

Everything the receiving agent still had to write from behavioral spec is now here — verbatim from the source `lib/prototype.ts`. Copy every function into `lib/calendar/calendar.ts`. Do not modify. Do not "improve." Every quirk is load-bearing.

The order below matches the source file's order and matches the order the receiving agent should paste them in.

### T.1 — Calendar grid render + click + drag/drop

```ts
function renderCal() {
  $('#dowRow').innerHTML = DOW.map(d => `<div class="dow">${d}</div>`).join('');
  $('#calMonth').textContent = MONTHS[calRef.getMonth()] + ' ' + calRef.getFullYear();
  const first = new Date(calRef.getFullYear(), calRef.getMonth(), 1);
  const start = new Date(first); start.setDate(1 - first.getDay());
  let html = '';
  for (let i = 0; i < 42; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i);
    const dim = d.getMonth() !== calRef.getMonth();
    const isToday = iso(d) === iso(today);
    const dayEvents = events.filter(e => e.date === iso(d) && passesFilter(e))
      .slice().sort((a, b) => evRankFor(a) - evRankFor(b));
    html += `<div class="cell ${dim ? 'dim' : ''} ${isToday ? 'today' : ''}" data-date="${iso(d)}">
      <div class="dnum">${d.getDate()}</div>
      ${dayEvents.map(e => {
        const isIB = isInboundType(e.type);
        const label = (isIB && e.type !== 'shipment')
          ? ((e.po && e.po.trim()) || e.ship || TYPE_LABEL[e.type])
          : (e.ship || TYPE_LABEL[e.type]);
        const shippedCls = (!isIB && e.shipped) ? ' shipped' : '';
        const shipMark  = (!isIB && e.shipped) ? '✓ ' : '';
        const shipTitle = (!isIB && e.shipped) ? ` · Shipped${e.shippedAt ? ' ' + e.shippedAt : ''}` : '';
        const dragAttr  = (role === 'admin' && !e._bid) ? 'draggable="true" data-draggable="1"' : '';
        return `<div class="ev ${e._bid ? 'bid' : e.type}${shippedCls}" data-ev="${e.id}" ${dragAttr}
          title="${e._bid ? 'Reminder' : TYPE_LABEL[e.type]}: ${e.ship || ''}${(isIB && e.type !== 'shipment' && e.po) ? ' · PO ' + e.po : ''}${shipTitle}">
          <span class="ev-ic">${iconFor(e)}</span>${shipMark}${label}</div>`;
      }).join('')}
    </div>`;
  }
  $('#calGrid').innerHTML = html;
}

// Prev/next month + Today + click handlers
$('#prevM').onclick   = () => { calRef.setMonth(calRef.getMonth() - 1); renderCal(); };
$('#nextM').onclick   = () => { calRef.setMonth(calRef.getMonth() + 1); renderCal(); };
$('#todayBtn').onclick = () => { calRef = new Date(today.getFullYear(), today.getMonth(), 1); renderCal(); };
$('#calGrid').addEventListener('click', e => {
  const evEl = e.target.closest('.ev');
  if (evEl) {
    const id = +evEl.dataset.ev;
    role === 'admin' ? openEvent(id) : openEventView(id);
    return;
  }
  if (role !== 'admin') return;
  const cell = e.target.closest('.cell');
  if (cell) openEvent(null, cell.dataset.date);
});
$('#addEventBtn').onclick = () => openEvent(null, iso(today));

// ===== Calendar filters =====
function syncFilterBtnLabel() {
  const allCats = ['inbound', 'ib_tent', 'ob_sched', 'ob_tent', 'shipment', '_bid'];
  const allOn = allCats.every(c => calFilter.cats.has(c));
  $('#fReset').textContent = allOn ? 'clear' : 'check all';
}
$('#calFilters').addEventListener('click', e => {
  const cat = e.target.closest('[data-fcat]');
  if (cat) {
    const c = cat.dataset.fcat;
    if (calFilter.cats.has(c)) calFilter.cats.delete(c); else calFilter.cats.add(c);
    cat.classList.toggle('on');
    syncFilterBtnLabel();
    renderCal();
    return;
  }
  const hs = e.target.closest('[data-fhideshipped]');
  if (hs) {
    calFilter.showShipped = !calFilter.showShipped;
    hs.classList.toggle('on', calFilter.showShipped);
    hs.textContent = calFilter.showShipped ? 'Show shipped' : 'Hide shipped';
    renderCal();
    return;
  }
  if (e.target.id === 'fReset') {
    const allCats = ['inbound', 'ib_tent', 'ob_sched', 'ob_tent', 'shipment', '_bid'];
    const allOn = allCats.every(c => calFilter.cats.has(c));
    if (allOn) {
      calFilter.cats = new Set();
      $$('#calFilters .fchip[data-fcat]').forEach(ch => ch.classList.remove('on'));
    } else {
      calFilter.cats = new Set(allCats);
      calFilter.q = ''; $('#calSearch').value = '';
      $$('#calFilters .fchip[data-fcat]').forEach(ch => ch.classList.add('on'));
    }
    e.target.textContent = allOn ? 'check all' : 'clear';
    renderCal();
    syncFilterBtnLabel();
  }
});
$('#calSearch').addEventListener('input', e => { calFilter.q = e.target.value.trim(); renderCal(); });

// ===== Drag an event tile to another day to reschedule (admin only) =====
let dragEvId = null;
$('#calGrid').addEventListener('dragstart', e => {
  if (role !== 'admin') return;
  const tile = e.target.closest('.ev[data-draggable]');
  if (!tile) { e.preventDefault(); return; }
  dragEvId = +tile.dataset.ev;
  e.dataTransfer.effectAllowed = 'move';
  try { e.dataTransfer.setData('text/plain', String(dragEvId)); } catch (_) {}
  tile.style.opacity = '.4';
});
$('#calGrid').addEventListener('dragend', e => {
  const tile = e.target.closest('.ev'); if (tile) tile.style.opacity = '';
  $$('.cell.drop-target').forEach(c => c.classList.remove('drop-target'));
});
$('#calGrid').addEventListener('dragover', e => {
  if (role !== 'admin' || dragEvId == null) return;
  const cell = e.target.closest('.cell'); if (!cell) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  $$('.cell.drop-target').forEach(c => { if (c !== cell) c.classList.remove('drop-target'); });
  cell.classList.add('drop-target');
});
$('#calGrid').addEventListener('drop', e => {
  if (role !== 'admin' || dragEvId == null) return;
  const cell = e.target.closest('.cell'); if (!cell) return;
  e.preventDefault();
  const ev = events.find(x => x.id === dragEvId);
  if (ev && cell.dataset.date && ev.date !== cell.dataset.date) {
    ev.date = cell.dataset.date;
    void db.upsertEvent(ev);
    renderAll();
  }
  dragEvId = null;
});
```

### T.2 — Event modal: type switching, truck-arc picker, open/save/cancel/delete/unlink, viewer detail

```ts
function syncTypeFields() {
  const t = $('#evType').value;
  const isIB = isInboundType(t);
  $$('.ib-fields').forEach(x => x.style.display = isIB ? 'block' : 'none');
  $$('.ob-fields').forEach(x => x.style.display = isIB ? 'none' : 'block');
  if (!isIB) renderTruckArcPicker();
  $('#evShipLbl').textContent = isIB ? 'Shipment name' : 'Truck name';
  $('#evShip').placeholder = isIB ? 'e.g. Mantis' : 'e.g. Truck A';
  const swatchVar = ({ inbound: '--inbound', ib_tent: '--ib-tent', ob_tent: '--ob-tent', ob_sched: '--ob-sched', shipment: '--shipment' })[t];
  $('#evTypeSwatch').style.background = `var(${swatchVar})`;
  updateLinkField(isIB);
}
function updateLinkField(isIB) {
  const alreadyLinked = editingEvId && (events.find(e => e.id === editingEvId) || {}).linkedFrom;
  const avail = manualInbound.filter(m => !m.completed);
  const show = isIB && !promoteManualId && !alreadyLinked && avail.length > 0;
  $('#evLinkField').style.display = show ? 'block' : 'none';
  if (!show) { linkedPlanId = null; $('#evLinkPlan').value = ''; return; }
  const cur = $('#evLinkPlan').value;
  $('#evLinkPlan').innerHTML = '<option value="">— none —</option>' +
    avail.map(m => `<option value="${m.id}">${m.ship || '(no name)'}${m.po ? ' · ' + m.po : ''} — L1 ${fmtNum(m.l1 || 0)} / L2 ${fmtNum(m.l2 || 0)} / L3 ${fmtNum(m.l3 || 0)}</option>`).join('');
  if (avail.some(m => String(m.id) === cur)) $('#evLinkPlan').value = cur;
}
$('#evLinkPlan').addEventListener('change', e => {
  const id = e.target.value;
  if (!id) { linkedPlanId = null; return; }
  const m = manualInbound.find(x => String(x.id) === id);
  if (!m) return;
  linkedPlanId = id;
  $('#evShip').value = m.ship || '';
  $('#evPO').value = m.po || '';
  $('#evL1').value = fmtNum(m.l1); $('#evL2').value = fmtNum(m.l2); $('#evL3').value = fmtNum(m.l3);
  $('#evPallets').value = m.pallets != null ? m.pallets : '';
  $('#evWeight').value = m.weight != null ? m.weight : '';
});
$('#evType').addEventListener('change', syncTypeFields);
function setObOptions(visible) {
  $$('#evType .ob-opt').forEach(o => { o.hidden = !visible; o.disabled = !visible; });
}

// Build the checklist of ARCs available to load on THIS truck.
// Shows: ARCs not on any truck (available) + ARCs already on this truck (so you can uncheck).
function renderTruckArcPicker() {
  const box = $('#evTruckArcs'); if (!box) return;
  const onThis = new Set(editingTruckArcs);
  const seen = new Set(); const cands = [];
  // 1) completed (built) ARCs — available, or already on this truck
  completed.forEach(c => {
    const k = arcKey(c.ship, c.arc);
    if (seen.has(k)) return; seen.add(k);
    const other = assignedToTruckOther(c.ship, c.arc, editingEvId);
    if (c.shipped && !onThis.has(k)) return;
    if (other && !onThis.has(k)) return;
    cands.push({ k, ship: c.ship, arc: c.arc, pal: arcPallets[k] || 0, building: false });
  });
  // 2) still-building ARCs — selectable for planning
  const bld = buildingArcs();
  Object.entries(bld).forEach(([k, b]) => {
    if (seen.has(k)) return; seen.add(k);
    const other = assignedToTruckOther(b.ship, b.arc, editingEvId);
    if (other && !onThis.has(k)) return;
    cands.push({ k, ship: b.ship, arc: b.arc, pal: arcPallets[k] || 0, building: true, finish: b.finish });
  });
  if (!cands.length) {
    box.innerHTML = `<div style="color:var(--txt3);font-size:12px">No ARCs available. Add ARCs in the Posted tab first.</div>`;
    $('#evTruckSum').textContent = '';
    return;
  }
  cands.sort((a, b) => {
    const av = onThis.has(a.k) ? 0 : 1, bv = onThis.has(b.k) ? 0 : 1;
    return av - bv;
  });
  box.innerHTML = cands.map(c => {
    const finTxt = c.building && c.finish
      ? ` <span class="ta-building">building · ${c.finish.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>` : '';
    return `<label class="truck-arc-row ${onThis.has(c.k) ? 'on' : ''} ${c.building ? 'building' : ''}">
      <input type="checkbox" data-truck-arc="${c.k}" ${onThis.has(c.k) ? 'checked' : ''}>
      <span class="ta-name">${c.ship} <span style="color:var(--txt3)">${c.arc}</span>${finTxt}</span>
      <span class="ta-pal">${fmtNum(c.pal)} pal</span>
    </label>`;
  }).join('');
  updateTruckSum();
}

function updateTruckSum() {
  const completedKeys = new Set(completed.map(c => arcKey(c.ship, c.arc)));
  let ready = 0, readyN = 0, planned = 0, plannedN = 0;
  editingTruckArcs.forEach(k => {
    const pal = arcPallets[k] || 0;
    if (completedKeys.has(k)) { ready += pal; readyN++; }
    else                       { planned += pal; plannedN++; }
  });
  ready = Math.round(ready * 100) / 100;
  planned = Math.round(planned * 100) / 100;
  const totalPal = Math.round((ready + planned) * 100) / 100;
  let txt;
  if (!editingTruckArcs.length) {
    txt = 'No ARCs selected yet — check the boxes above to load this truck.';
  } else {
    txt = `${readyN} ready · ${fmtNum(ready)} pallets`;
    if (plannedN) txt += `  ·  ${plannedN} still building · ${fmtNum(planned)} planned`;
  }
  const [cap, capColor, capLbl] = truckPalletStatus(totalPal);
  let warn = '';
  if (editingTruckArcs.length && cap === 'over')
    warn = `<div style="margin-top:6px;color:${capColor};font-weight:600;font-size:11.5px">⚠ ${fmtNum(totalPal)} pallets — over the ${TRUCK_PALLET_MAX}-pallet truck cap</div>`;
  else if (editingTruckArcs.length && cap === 'full')
    warn = `<div style="margin-top:6px;color:${capColor};font-size:11.5px">${fmtNum(totalPal)} pallets — near truck capacity (${TRUCK_PALLET_TARGET}–${TRUCK_PALLET_MAX})</div>`;
  $('#evTruckSum').innerHTML = txt + warn;
}

// is this ARC on a truck OTHER than the one we're editing?
function assignedToTruckOther(ship, arc, exceptId) {
  const k = arcKey(ship, arc);
  for (const e of events) {
    if (e.id === exceptId) continue;
    if (e.truckArcs && e.truckArcs.includes(k) && !e.shipped) return e.ship || 'truck';
  }
  return null;
}

$('#evTruckArcs')?.addEventListener('change', e => {
  const c = e.target.closest('[data-truck-arc]'); if (!c) return;
  const k = c.dataset.truckArc;
  if (c.checked) { if (!editingTruckArcs.includes(k)) editingTruckArcs.push(k); }
  else            { editingTruckArcs = editingTruckArcs.filter(x => x !== k); }
  const row = c.closest('.truck-arc-row'); if (row) row.classList.toggle('on', c.checked);
  updateTruckSum();
});

// ===== Open the edit modal for an event (admin) =====
function openEvent(id, date) {
  promoteManualId = null;
  linkedPlanId = null;
  $('#evLinkPlan').value = '';
  setObOptions(true);
  editingEvId = id;
  const ev = id ? events.find(e => e.id === id) : null;
  $('#evTitle').textContent = id ? 'Edit event' : 'Add event';
  $('#evType').value = ev ? ev.type : 'ib_tent';
  $('#evDate').value = ev ? ev.date : (date || iso(today));
  $('#evShip').value = ev ? (ev.ship || '') : '';
  $('#evPO').value = ev ? (ev.po || '') : '';
  $('#evL1').value = ev ? fmtNum(ev.l1) : '';
  $('#evL2').value = ev ? fmtNum(ev.l2) : '';
  $('#evL3').value = ev ? fmtNum(ev.l3) : '';
  $('#evPallets').value = ev && ev.pallets != null ? ev.pallets : '';
  $('#evWeight').value = ev && ev.weight != null ? ev.weight : '';
  $('#evBOL').value = ev ? (ev.bol || '') : '';
  $('#evPalletsOB').value = ev && ev.pallets != null ? ev.pallets : '';
  $('#evWeightOB').value = ev && ev.weight != null ? ev.weight : '';
  $('#evNotes').value = ev ? (ev.notes || '') : '';
  editingTruckArcs = ev && Array.isArray(ev.truckArcs) ? ev.truckArcs.slice() : [];
  $('#evShipped').checked = !!(ev && ev.shipped);
  renderTruckArcPicker();
  $('#evDelete').style.display = id ? 'block' : 'none';
  if (ev && ev.linkedFrom) {
    $('#evLinkedText').textContent = `Linked from plan: ${ev.linkedFrom} (merged into this event)`;
    $('#evLinkedBanner').style.display = 'flex';
  } else {
    $('#evLinkedBanner').style.display = 'none';
  }
  syncTypeFields();
  $('#evOverlay').classList.add('on');
}

// ===== Read-only detail panel (viewer) =====
function openEventView(id) {
  const ev = events.find(e => e.id === id); if (!ev) return;
  const isIB = isInboundType(ev.type);
  const dateStr = ev.date
    ? new Date(ev.date + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
    : '';
  const has = v => v !== null && v !== undefined && String(v).trim() !== '' && !(typeof v === 'number' && isNaN(v));
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const lines = [];
  const add = (label, val) => {
    if (has(val)) lines.push(
      `<div style="display:flex;justify-content:space-between;gap:16px;padding:8px 0;border-bottom:0.5px solid var(--line)"><span style="color:var(--txt2);font-size:12px">${label}</span><span style="font-weight:500;text-align:right">${esc(val)}</span></div>`
    );
  };
  add('Category', TYPE_LABEL[ev.type]);
  add('Date', dateStr);
  add(isIB ? 'Shipment' : 'Truck', ev.ship);
  if (isIB) {
    add('PO number(s)', ev.po);
    add('L1 hours', has(ev.l1) && ev.l1 !== 0 ? fmtNum(ev.l1) : null);
    add('L2 hours', has(ev.l2) && ev.l2 !== 0 ? fmtNum(ev.l2) : null);
    add('L3 hours', has(ev.l3) && ev.l3 !== 0 ? fmtNum(ev.l3) : null);
    add('Pallets', ev.pallets);
    add('Weight', has(ev.weight) ? Number(ev.weight).toLocaleString() : null);
  } else {
    const shippedBadge = ev.shipped
      ? `<span style="display:inline-flex;align-items:center;gap:6px;color:var(--ok);font-weight:600"><span style="width:7px;height:7px;border-radius:50%;background:var(--ok)"></span>Shipped${ev.shippedAt ? ` <span style="color:var(--txt3);font-weight:400">· ${ev.shippedAt}</span>` : ''}</span>`
      : `<span style="display:inline-flex;align-items:center;gap:6px;color:var(--txt2)"><span style="width:7px;height:7px;border-radius:50%;background:var(--txt3)"></span>Not yet shipped</span>`;
    lines.push(`<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:0.5px solid var(--line)"><span style="color:var(--txt2);font-size:12px">Status</span>${shippedBadge}</div>`);
    add('BOL number', ev.bol);
    const tp = truckPalletTotal(ev);
    if (tp != null) {
      const [cap, capColor, capLbl] = truckPalletStatus(tp);
      const capNote = cap !== 'ok' ? ` <span style="color:${capColor};font-size:11px;font-weight:600">${cap === 'over' ? '⚠ over cap' : capLbl}</span>` : '';
      lines.push(`<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:0.5px solid var(--line)"><span style="color:var(--txt2);font-size:12px">Pallets</span><span style="font-weight:500">${fmtNum(tp)}${capNote}</span></div>`);
    }
    add('Weight', has(ev.weight) ? Number(ev.weight).toLocaleString() : null);
    if (Array.isArray(ev.truckArcs) && ev.truckArcs.length) {
      const completedKeys = new Set(completed.map(c => arcKey(c.ship, c.arc)));
      const bld = buildingArcs();
      const sortedKeys = ev.truckArcs.slice().sort((ka, kb) => {
        const ra = completedKeys.has(ka), rb = completedKeys.has(kb);
        if (ra !== rb) return ra ? -1 : 1;
        if (ra && rb) return 0;
        const fa = bld[ka] && bld[ka].finish ? bld[ka].finish.getTime() : Infinity;
        const fb = bld[kb] && bld[kb].finish ? bld[kb].finish.getTime() : Infinity;
        return fa - fb;
      });
      const items = sortedKeys.map(k => {
        const [ship, arc] = k.split('|');
        const pal = arcPallets[k] || 0;
        const ready = completedKeys.has(k);
        const finish = bld[k] && bld[k].finish
          ? bld[k].finish.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
          : null;
        const tag = ready
          ? `<span style="color:var(--ok);font-size:10.5px;margin-left:6px">ready</span>`
          : `<span style="color:var(--warn);font-size:10.5px;font-style:italic;margin-left:6px">building${finish ? ' · ' + finish : ''}</span>`;
        const dot = ready ? 'var(--ok)' : 'var(--warn)';
        return `<div style="display:flex;align-items:center;gap:8px"><span style="width:6px;height:6px;border-radius:50%;background:${dot};flex:0 0 auto"></span><span style="font-weight:500;flex:1">${esc(ship)} <span style="color:var(--txt3)">${esc(arc)}</span>${tag}</span><span style="color:var(--txt2);font-size:12px">${fmtNum(pal)} pal</span></div>`;
      }).join('');
      const readyN = ev.truckArcs.filter(k => completedKeys.has(k)).length;
      lines.push(`<div style="padding:8px 0;border-bottom:0.5px solid var(--line)"><div style="color:var(--txt2);font-size:12px;margin-bottom:8px">ARCs on this truck <span style="color:var(--txt3)">(${readyN}/${ev.truckArcs.length} ready)</span></div><div style="display:flex;flex-direction:column;gap:6px">${items}</div></div>`);
    }
    if (has(ev.notes)) {
      lines.push(`<div style="padding:8px 0;border-bottom:0.5px solid var(--line)"><div style="color:var(--txt2);font-size:12px;margin-bottom:4px">Notes</div><div style="font-weight:500;white-space:pre-wrap">${esc(ev.notes)}</div></div>`);
    }
  }
  $('#evViewTitle').textContent = ev.ship || TYPE_LABEL[ev.type];
  $('#evViewBody').innerHTML = lines.join('') || '<p style="color:var(--txt3)">No additional details.</p>';
  $('#evViewOverlay').classList.add('on');
}
$('#evViewClose').onclick = () => $('#evViewOverlay').classList.remove('on');

// Open the modal, pre-filled from a manual inbound row being promoted onto the calendar
function openEventFromManual(manId) {
  const m = manualInbound.find(x => String(x.id) === String(manId));
  if (!m) return;
  promoteManualId = manId;
  setObOptions(false);
  editingEvId = null;
  $('#evTitle').textContent = 'Schedule onto calendar';
  $('#evType').value = 'ib_tent';
  $('#evDate').value = iso(today);
  $('#evShip').value = m.ship || '';
  $('#evPO').value = m.po || '';
  $('#evL1').value = fmtNum(m.l1); $('#evL2').value = fmtNum(m.l2); $('#evL3').value = fmtNum(m.l3);
  $('#evPallets').value = m.pallets != null ? m.pallets : '';
  $('#evWeight').value = m.weight != null ? m.weight : '';
  $('#evBOL').value = '';
  $('#evPalletsOB').value = ''; $('#evWeightOB').value = '';
  $('#evNotes').value = '';
  $('#evDelete').style.display = 'none';
  syncTypeFields();
  $('#evOverlay').classList.add('on');
}

$('#evCancel').onclick = () => {
  promoteManualId = null; linkedPlanId = null;
  $('#evOverlay').classList.remove('on');
};

$('#evSave').onclick = () => {
  const t = $('#evType').value;
  const isIB = isInboundType(t);
  const num = v => v === '' ? null : parseFloat(v);
  if (!$('#evDate').value) { alert('A date is required to place this on the calendar.'); return; }
  const data: any = { type: t, date: $('#evDate').value, ship: $('#evShip').value.trim() };
  if (isIB) {
    data.po = $('#evPO').value.trim();
    data.l1 = num($('#evL1').value) || 0;
    data.l2 = num($('#evL2').value) || 0;
    data.l3 = num($('#evL3').value) || 0;
    data.pallets = num($('#evPallets').value);
    data.weight  = num($('#evWeight').value);
  } else {
    data.bol = $('#evBOL').value.trim();
    data.weight = num($('#evWeightOB').value);
    data.notes = $('#evNotes').value.trim();
    data.truckArcs = editingTruckArcs.slice();
    data.shipped = $('#evShipped').checked;
    const palSum = editingTruckArcs.reduce((s, k) => s + (arcPallets[k] || 0), 0);
    data.pallets = editingTruckArcs.length
      ? Math.round(palSum * 100) / 100
      : num($('#evPalletsOB').value);
  }
  let linkedName = null;
  if (linkedPlanId && isIB) {
    const lp = manualInbound.find(m => String(m.id) === String(linkedPlanId));
    if (lp) linkedName = lp.ship || lp.po || 'a plan';
  }
  if (linkedName) data.linkedFrom = linkedName;

  if (editingEvId) {
    const ev = events.find(e => e.id === editingEvId);
    Object.assign(ev, data);
    // If this was the auto bid marker and the user edited it, they're claiming it — detach the auto flag.
    delete ev._bid;
    void db.upsertEvent(ev);
  } else {
    data.id = Date.now();
    events.push(data);
    void db.upsertEvent(data);
  }
  // A shipped truck ships all its ARCs; un-shipping returns them to the floor.
  if (!isIB) {
    const shipped = $('#evShipped').checked;
    editingTruckArcs.forEach(k => {
      completed.forEach(c => {
        if (arcKey(c.ship, c.arc) === k) {
          c.shipped = shipped;
          c.shippedAt = shipped ? getNow().toLocaleString() : null;
          if (c._dbId != null)
            void db.updateCompletedShipped(c._dbId, !!c.shipped, c.shippedAt ?? null);
        }
      });
    });
  }
  if (promoteManualId) {
    void db.deleteManualInbound(parseInt(promoteManualId));
    manualInbound = manualInbound.filter(m => String(m.id) !== String(promoteManualId));
    promoteManualId = null;
  }
  if (linkedPlanId && isIB) {
    void db.deleteManualInbound(parseInt(linkedPlanId));
    manualInbound = manualInbound.filter(m => String(m.id) !== String(linkedPlanId));
  }
  linkedPlanId = null;
  $('#evOverlay').classList.remove('on');
  renderAll();
};

$('#evDelete').onclick = () => {
  void db.deleteEvent(editingEvId);
  events = events.filter(e => e.id !== editingEvId);
  $('#evOverlay').classList.remove('on');
  renderAll();
};

$('#evUnlinkBtn').onclick = () => {
  const ev = events.find(e => e.id === editingEvId);
  if (!ev || !ev.linkedFrom) return;
  if (!confirm(`Unlink "${ev.linkedFrom}"? Its shipment and hours move back to Inbound Hours as a manual row. The calendar event keeps its PO# and date.`)) return;
  manualInbound.push({
    id: Date.now(),
    ship: ev.linkedFrom || ev.ship || '',
    po: ev.po || '',
    l1: ev.l1 || 0, l2: ev.l2 || 0, l3: ev.l3 || 0,
    pallets: ev.pallets ?? null, weight: ev.weight ?? null,
    completed: false,
  });
  ev.ship = '';
  ev.l1 = 0; ev.l2 = 0; ev.l3 = 0;
  ev.pallets = null; ev.weight = null;
  delete ev.linkedFrom;
  const newMan = manualInbound[manualInbound.length - 1];
  void db.upsertManualInbound(newMan);
  void db.upsertEvent(ev);
  $('#evOverlay').classList.remove('on');
  renderAll();
};
```

### T.3 — Building-ARCs helper (used by truck picker + projection)

```ts
// Still-building ARCs (have active, not-done rows) with their latest finish date across lines.
function buildingArcs() {
  const now = getNow();
  const arcFinish = {}; const info = {};
  [1, 2, 3].forEach(line => {
    let cursor = new Date(now);
    (posted[line] || []).forEach(r => {
      if (r.done) return;
      const res = calcFinish(cursor, r.hrs);
      if (res.finish) {
        cursor = res.finish;
        const k = arcKey(r.ship, r.arc);
        if (!arcFinish[k] || res.finish > arcFinish[k]) arcFinish[k] = res.finish;
        info[k] = { ship: r.ship, arc: r.arc, finish: res.finish };
      }
    });
  });
  Object.keys(info).forEach(k => info[k].finish = arcFinish[k]);
  return info;
}
```

### T.4 — ARC pallet counts render + edit

```ts
function uniqueArcs() {
  // Ordered, de-duped list of ARCs with at least one ACTIVE row (still building).
  const seen = new Map();
  [1, 2, 3].forEach(line => (posted[line] || []).forEach(r => {
    const k = arcKey(r.ship, r.arc);
    if (!seen.has(k)) seen.set(k, { ship: r.ship, arc: r.arc, key: k, state: 'active' });
  }));
  return [...seen.values()];
}
function renderArcPallets() {
  const arcs = uniqueArcs();
  const sorted = arcs.slice().sort((a, b) => {
    const az = (arcPallets[a.key] || 0) === 0, bz = (arcPallets[b.key] || 0) === 0;
    return az === bz ? 0 : (az ? 1 : -1);
  });
  let html = '<thead><tr><th>Shipment</th><th>ARC</th><th class="num">Pallets</th></tr></thead><tbody>';
  if (!sorted.length)
    html += '<tr><td colspan="3" style="color:var(--txt3)">No ARCs in build. Add ARCs in the tracker above.</td></tr>';
  sorted.forEach(a => {
    const pal = arcPallets[a.key] || 0;
    const needs = pal === 0;
    const palCell = `<span class="viewer-only">${fmtNum(pal)}</span><input class="admin-only hrs-edit" type="number" step="0.01" min="0" data-arcpal="${a.key}" value="${fmtNum(pal)}" style="width:80px;padding:4px 8px;text-align:right" title="Total pallets for this ARC">`;
    html += `<tr class="${needs ? 'needs-pal' : ''}"><td>${needs ? `<span style="color:var(--warn);font-weight:600">${a.ship}</span><span class="needs-tag">needs count</span>` : a.ship}</td><td>${a.arc}</td><td class="num">${palCell}</td></tr>`;
  });
  html += '</tbody>';
  $('#arcPalTbl').innerHTML = html;
}
$('#arcPalTbl')?.addEventListener('change', e => {
  const inp = e.target.closest('[data-arcpal]');
  if (!inp || role !== 'admin') return;
  const k = inp.dataset.arcpal;
  const v = parseFloat(inp.value);
  if (isNaN(v) || v < 0) { inp.value = fmtNum(arcPallets[k] || 0); return; }
  arcPallets[k] = v;
  void db.setArcPalletsCount(k, v);
  renderArcPallets();
  renderDockSummary();
});
```

### T.5 — Posted Hours: render + done toggle + add + hours edit + rename cascade + drag/drop

```ts
function renderPosted() {
  const now = getNow();
  let html = '<thead><tr><th>Shipment</th><th>ARC</th><th class="num">Remaining hrs</th><th>Projected finish</th><th></th></tr></thead><tbody>';
  const metrics = [];
  [1, 2, 3].forEach(line => {
    const rows = posted[line];
    const total = rows.reduce((s, r) => s + (r.done ? 0 : r.hrs), 0);
    metrics.push(total);
    html += `<tr class="line-hdr"><td colspan="5">Line ${line} <span style="color:var(--txt3);font-weight:400">(L${line} work)</span></td></tr>`;
    let cursor = new Date(now);
    rows.forEach((r, i) => {
      if (r.done) {
        html += `<tr class="prow line-done" draggable="false" data-line="${line}" data-id="${r.id}">
          <td><span class="drag-h admin-only" title="Drag to reorder within line">⠿</span>${r.ship}</td>
          <td>${r.arc}</td>
          <td class="num"><span class="viewer-only">0</span><input class="admin-only hrs-edit" type="number" value="0" style="width:72px;padding:4px 6px;text-align:right" disabled title="Line complete — 0 hours remaining (original ${fmtNum(r.hrs)}h; undo to restore)"></td>
          <td class="finish"><span style="color:var(--ok)">line done</span></td>
          <td class="admin-only" style="text-align:right"><button class="icon" data-done="${line}:${r.id}" title="Undo — mark this line not done" style="color:var(--ok)">↩</button></td></tr>`;
        return;
      }
      const res = calcFinish(cursor, r.hrs);
      let finishTxt;
      if (res.label === 'Complete') { finishTxt = '—'; }
      else if (res.finish) {
        const fd = res.finish, isToday = fd.toDateString() === now.toDateString();
        if (isToday) { finishTxt = res.label; }
        else {
          const dayLbl = fd.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
          finishTxt = `${dayLbl} · ${res.label}` + (res.daysOut > 0 ? ` <span style="color:var(--txt3)">(+${res.daysOut}d)</span>` : '');
        }
      } else { finishTxt = res.label; }
      if (res.finish) cursor = res.finish;
      html += `<tr class="prow" draggable="false" data-line="${line}" data-id="${r.id}">
        <td><span class="drag-h admin-only" title="Drag to reorder within line">⠿</span><span class="viewer-only">${r.ship}</span><input class="admin-only name-edit" data-rename="${line}:${r.id}:ship" value="${(r.ship || '').replace(/"/g, '&quot;')}" title="Rename shipment (updates this ARC across all lines)"></td>
        <td><span class="viewer-only">${r.arc}</span><input class="admin-only name-edit" data-rename="${line}:${r.id}:arc" value="${(r.arc || '').replace(/"/g, '&quot;')}" title="Rename ARC (updates across all lines, keeps pallet/truck links)"></td>
        <td class="num"><span class="viewer-only">${fmtNum(r.hrs)}</span><input class="admin-only hrs-edit" type="number" step="0.01" min="0" data-hrs="${line}:${r.id}" value="${fmtNum(r.hrs)}" style="width:72px;padding:4px 6px;text-align:right" title="Edit remaining hours"></td>
        <td class="finish ${i === 0 ? 'next' : ''}">${finishTxt}</td>
        <td class="admin-only" style="text-align:right"><button class="icon" data-done="${line}:${r.id}" title="Mark this line done">✓</button></td></tr>`;
    });
    html += `<tr class="total-row"><td colspan="2">Line ${line} total</td><td class="num">${fmtNum(total)}</td><td colspan="2"></td></tr>`;
    html += `<tr class="add-row admin-only"><td><input data-add-ship="${line}" placeholder="Shipment" style="width:100%;padding:5px 8px"></td>
      <td><input data-add-arc="${line}" placeholder="ARC" style="width:100%;padding:5px 8px"></td>
      <td class="num"><input data-add-hrs="${line}" type="number" step="0.01" placeholder="hrs" style="width:80px;padding:5px 8px;text-align:right"></td>
      <td></td><td style="text-align:right"><button class="icon" data-add="${line}" title="Add to Line ${line}" style="color:var(--ok);font-size:16px">+</button></td></tr>`;
  });
  html += '</tbody>';
  $('#postedTbl').innerHTML = html;
  $('#postedMetrics').innerHTML = [1, 2, 3].map((l, i) =>
    `<div class="metric"><div class="lbl">L${l} posted hours</div><div class="val">${fmtNum(metrics[i])}</div></div>`
  ).join('');
  if (typeof enableHandleDrag === 'function') enableHandleDrag();
}

// Click: Done toggle → cascade to Completed if ALL lines' rows for this ARC are done. Add row.
$('#postedTbl').addEventListener('click', e => {
  const done = e.target.closest('[data-done]');
  if (done && role === 'admin') {
    const [line, id] = done.dataset.done.split(':');
    const r = posted[line].find(x => x.id === id);
    if (!r) return;
    r.done = !r.done;
    void db.upsertPostedRow(Number(line) as 1|2|3, r, posted[line].indexOf(r));
    // If ALL rows for this ARC (across all lines) are now done → aggregate into Completed.
    const k = arcKey(r.ship, r.arc);
    const allRows = [];
    [1, 2, 3].forEach(L => (posted[L] || []).forEach(x => {
      if (arcKey(x.ship, x.arc) === k) allRows.push({ L, x });
    }));
    const allDone = allRows.length > 0 && allRows.every(o => o.x.done);
    if (allDone) {
      const snapshot = allRows.map(o => ({ line: o.L, id: o.x.id, ship: o.x.ship, arc: o.x.arc, hrs: o.x.hrs }));
      const newCompleted = { ship: r.ship, arc: r.arc, arcK: k, completedAt: getNow().toLocaleString(), shipped: false, rows: snapshot };
      completed.push(newCompleted);
      const insertedIdx = completed.length - 1;
      void db.addCompleted(newCompleted, insertedIdx).then(dbId => {
        if (completed[insertedIdx]) completed[insertedIdx]._dbId = dbId;
      });
      void db.deletePostedRowsByArc(r.ship, r.arc);
      [1, 2, 3].forEach(L => { posted[L] = (posted[L] || []).filter(x => arcKey(x.ship, x.arc) !== k); });
    }
    renderAll();
    return;
  }
  const add = e.target.closest('[data-add]');
  if (add && role === 'admin') {
    const line = add.dataset.add;
    const ship = $(`[data-add-ship="${line}"]`).value.trim();
    const arc  = $(`[data-add-arc="${line}"]`).value.trim();
    const hrs  = parseFloat($(`[data-add-hrs="${line}"]`).value);
    if (!ship || !arc || isNaN(hrs)) { alert('Enter shipment, ARC, and hours.'); return; }
    const newRow = { id: 'p' + Date.now(), ship, arc, hrs };
    posted[line].push(newRow);
    void db.upsertPostedRow(Number(line) as 1|2|3, newRow, posted[line].length - 1);
    renderPosted(); renderArcPallets();
  }
});

// Change: hours edit + rename cascade (5 targets: posted rows, completed, arcPallets, truckArcs, DB writes)
$('#postedTbl').addEventListener('change', e => {
  if (role !== 'admin') return;
  const hi = e.target.closest('[data-hrs]');
  if (hi) {
    const [line, id] = hi.dataset.hrs.split(':');
    const r = posted[line]?.find(x => String(x.id) === String(id));
    if (!r) return;
    const v = parseFloat(hi.value);
    if (isNaN(v) || v < 0) { hi.value = fmtNum(r.hrs); return; }
    r.hrs = v;
    void db.upsertPostedRow(Number(line) as 1|2|3, r, posted[line].indexOf(r));
    renderPosted();
    return;
  }
  const ri = e.target.closest('[data-rename]');
  if (ri) {
    const [line, id, field] = ri.dataset.rename.split(':');
    const r = posted[line]?.find(x => String(x.id) === String(id));
    if (!r) return;
    const oldShip = r.ship, oldArc = r.arc, oldKey = arcKey(oldShip, oldArc);
    const newVal = ri.value.trim();
    const newShip = field === 'ship' ? newVal : oldShip;
    const newArc  = field === 'arc'  ? newVal : oldArc;
    const newKey = arcKey(newShip, newArc);
    if (newKey === oldKey) { renderPosted(); return; }
    if (!newShip) { ri.value = oldShip; return; }
    // 1) update every posted row that was this same ARC (all lines)
    [1, 2, 3].forEach(L => (posted[L] || []).forEach(x => {
      if (arcKey(x.ship, x.arc) === oldKey) { x.ship = newShip; x.arc = newArc; }
    }));
    void db.renamePostedArc(oldShip, oldArc, newShip, newArc);
    // 2) update any completed records for this ARC
    const renamedCompleted = [];
    completed.forEach(c => {
      if (arcKey(c.ship, c.arc) === oldKey) {
        c.ship = newShip; c.arc = newArc; c.arcK = newKey;
        renamedCompleted.push(c);
      }
    });
    if (renamedCompleted.length) void db.renameCompletedArc(oldShip, oldArc, newShip, newArc, newKey);
    // 3) migrate pallet count (merge onto new key if collision)
    if (arcPallets[oldKey] != null) {
      const merged = (arcPallets[newKey] || 0) + arcPallets[oldKey];
      arcPallets[newKey] = merged;
      if (newKey !== oldKey) {
        delete arcPallets[oldKey];
        void db.deleteArcPalletsByKey(oldKey);
      }
      void db.setArcPalletsCount(newKey, merged);
    }
    // 4) migrate truck assignments — bulk update events that had the old key
    const eventsTouched = [];
    events.forEach(ev => {
      if (Array.isArray(ev.truckArcs) && ev.truckArcs.includes(oldKey)) {
        ev.truckArcs = ev.truckArcs.map(k => k === oldKey ? newKey : k);
        ev.truckArcs = [...new Set(ev.truckArcs)];
        eventsTouched.push(ev);
      }
    });
    if (eventsTouched.length) void db.upsertEvents(eventsTouched);
    renderAll();
    return;
  }
});

// ===== Drag-to-reorder within a line (admin only) =====
function enableHandleDrag() {
  $$('.prow .drag-h').forEach(h => {
    h.onmousedown = () => { const tr = h.closest('.prow'); if (tr) tr.setAttribute('draggable', 'true'); };
    h.onmouseup   = () => { const tr = h.closest('.prow'); if (tr) tr.setAttribute('draggable', 'false'); };
  });
}
$('#postedTbl').addEventListener('dragstart', e => {
  const tr = e.target.closest('.prow'); if (!tr || role !== 'admin') return;
  dragActive = true; dragLine = tr.dataset.line; dragId = tr.dataset.id;
  tr.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
});
$('#postedTbl').addEventListener('dragover', e => {
  if (!dragActive) return;
  const tr = e.target.closest('.prow');
  if (!tr || tr.dataset.line !== dragLine) { e.dataTransfer.dropEffect = 'none'; return; }
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  $$('.prow').forEach(r => r.classList.remove('drop-above', 'drop-below'));
  const rect = tr.getBoundingClientRect();
  const below = (e.clientY - rect.top) > rect.height / 2;
  tr.classList.add(below ? 'drop-below' : 'drop-above');
});
$('#postedTbl').addEventListener('drop', e => {
  if (!dragActive) return;
  const tr = e.target.closest('.prow');
  if (!tr || tr.dataset.line !== dragLine) { cleanupDrag(); return; }
  e.preventDefault();
  const arr = posted[dragLine];
  const from = arr.findIndex(r => r.id === dragId);
  let to = arr.findIndex(r => r.id === tr.dataset.id);
  if (from < 0 || to < 0 || from === to) { cleanupDrag(); return; }
  const rect = tr.getBoundingClientRect();
  const below = (e.clientY - rect.top) > rect.height / 2;
  const [moved] = arr.splice(from, 1);
  to = arr.findIndex(r => r.id === tr.dataset.id);   // recompute after removal
  arr.splice(below ? to + 1 : to, 0, moved);
  const lineNum = Number(dragLine) as 1|2|3;
  void db.setPostedRowOrder(lineNum, arr.map(r => String(r.id)));
  cleanupDrag();
  renderPosted();
  enableHandleDrag();
});
$('#postedTbl').addEventListener('dragend', cleanupDrag);
function cleanupDrag() {
  dragActive = false; dragLine = null; dragId = null;
  $$('.prow').forEach(r => {
    r.classList.remove('dragging', 'drop-above', 'drop-below');
    r.setAttribute('draggable', 'false');
  });
}
```

### T.6 — Inbound Hours: render + drag/drop + click handlers + manual modal

```ts
// ===== Drag-to-reorder manual inbound rows (admin, unfiltered only) =====
let ibDragId = null;
function enableInboundDrag() {
  $$('#inboundTbl .ibrow[data-mid] .drag-h').forEach(h => {
    h.onmousedown = () => { const tr = h.closest('.ibrow'); if (tr) tr.setAttribute('draggable', 'true'); };
    h.onmouseup   = () => { const tr = h.closest('.ibrow'); if (tr) tr.setAttribute('draggable', 'false'); };
  });
}
$('#inboundTbl').addEventListener('dragstart', e => {
  const tr = e.target.closest('.ibrow[data-mid]'); if (!tr || role !== 'admin') return;
  dragActive = true; ibDragId = tr.dataset.mid;
  tr.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
});
$('#inboundTbl').addEventListener('dragover', e => {
  if (!dragActive || ibDragId === null) return;
  const tr = e.target.closest('.ibrow[data-mid]');
  if (!tr) { e.dataTransfer.dropEffect = 'none'; return; }
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  $$('#inboundTbl .ibrow').forEach(r => r.classList.remove('drop-above', 'drop-below'));
  const rect = tr.getBoundingClientRect();
  const below = (e.clientY - rect.top) > rect.height / 2;
  tr.classList.add(below ? 'drop-below' : 'drop-above');
});
$('#inboundTbl').addEventListener('drop', e => {
  if (!dragActive || ibDragId === null) return;
  const tr = e.target.closest('.ibrow[data-mid]');
  if (!tr) { cleanupInboundDrag(); return; }
  e.preventDefault();
  const from = manualInbound.findIndex(m => String(m.id) === String(ibDragId));
  let to = manualInbound.findIndex(m => String(m.id) === String(tr.dataset.mid));
  if (from < 0 || to < 0 || from === to) { cleanupInboundDrag(); return; }
  const rect = tr.getBoundingClientRect();
  const below = (e.clientY - rect.top) > rect.height / 2;
  const [moved] = manualInbound.splice(from, 1);
  to = manualInbound.findIndex(m => String(m.id) === String(tr.dataset.mid));
  manualInbound.splice(below ? to + 1 : to, 0, moved);
  void db.setManualInboundOrder(manualInbound.map(m => Number(m.id)));
  cleanupInboundDrag();
  renderInbound();
});
$('#inboundTbl').addEventListener('dragend', cleanupInboundDrag);
function cleanupInboundDrag() {
  dragActive = false; ibDragId = null;
  $$('#inboundTbl .ibrow').forEach(r => {
    r.classList.remove('dragging', 'drop-above', 'drop-below');
    r.setAttribute('draggable', 'false');
  });
}

// Merge calendar-side inbound events + manual rows.
function inboundRows() {
  const cal = events.filter(e => isInboundType(e.type)).map(e => ({
    src: 'calendar', ship: e.ship, po: e.po || '',
    l1: e.l1 || 0, l2: e.l2 || 0, l3: e.l3 || 0,
    pallets: e.pallets, weight: e.weight, date: e.date, evId: e.id,
    completed: !!e.completed,
  }));
  const man = manualInbound.map(m => ({
    src: 'manual', ship: m.ship, po: m.po || '',
    l1: m.l1 || 0, l2: m.l2 || 0, l3: m.l3 || 0,
    pallets: m.pallets, weight: m.weight, date: null, id: m.id,
    completed: !!m.completed,
  }));
  return cal.concat(man);
}

function renderInbound() {
  const srcF = $('#srcFilter').value, q = $('#shipSearch').value.toLowerCase();
  let rows = inboundRows().filter(r =>
    (srcF === 'all' || r.src === srcF) &&
    (!q || (r.ship || '').toLowerCase().includes(q) || (r.po || '').toLowerCase().includes(q))
  );
  // Sort dated (calendar) chronologically; undated (manual) at bottom.
  rows = rows.slice().sort((a, b) => {
    if (a.date && b.date) return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
    if (a.date && !b.date) return -1;
    if (!a.date && b.date) return 1;
    return 0;
  });
  const active = rows.filter(r => !r.completed);
  const tot = active.reduce((a, r) => ({ l1: a.l1 + r.l1, l2: a.l2 + r.l2, l3: a.l3 + r.l3 }), { l1: 0, l2: 0, l3: 0 });
  const wip = rows.filter(r => r.completed).reduce((a, r) => ({ l1: a.l1 + r.l1, l2: a.l2 + r.l2, l3: a.l3 + r.l3 }), { l1: 0, l2: 0, l3: 0 });
  const wipTotal = wip.l1 + wip.l2 + wip.l3;
  $('#inboundMetrics').innerHTML = `
    <div class="metric"><div class="lbl">L1 pending hours</div><div class="val">${fmtNum(tot.l1)}</div></div>
    <div class="metric"><div class="lbl">L2 pending hours</div><div class="val">${fmtNum(tot.l2)}</div></div>
    <div class="metric"><div class="lbl">L3 pending hours</div><div class="val">${fmtNum(tot.l3)}</div></div>`;
  const unfiltered = (srcF === 'all' && !q);
  let html = '<thead><tr><th class="admin-only" style="width:42px">Done</th><th>Shipment</th><th>Date</th><th>PO#</th><th>Source</th><th class="num">L1</th><th class="num">L2</th><th class="num">L3</th><th class="num">Pallets</th><th class="num">Weight</th><th class="admin-only"></th></tr></thead><tbody>';
  rows.forEach(r => {
    const idKey = r.src === 'calendar' ? ('cal:' + r.evId) : ('man:' + r.id);
    const canDrag = (r.src === 'manual' && unfiltered);
    html += `<tr class="ibrow ${r.completed ? 'ib-done' : ''}" ${canDrag ? `data-mid="${r.id}"` : ''}>
      <td class="admin-only" style="text-align:center"><input type="checkbox" data-chk="${idKey}" ${r.completed ? 'checked' : ''} title="Working — exclude from pending"></td>
      <td>${canDrag ? '<span class="drag-h admin-only" title="Drag to reorder manual rows">⠿</span>' : ''}${r.ship || ''}</td>
      <td style="white-space:nowrap">${r.date ? new Date(r.date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '<span style="color:var(--txt3)">—</span>'}</td>
      <td>${r.po || '<span style="color:var(--txt3)">—</span>'}</td>
      <td><span class="tag ${r.src === 'calendar' ? 'cal' : 'man'}">${r.src}</span></td>
      <td class="num">${fmtNum(r.l1)}</td><td class="num">${fmtNum(r.l2)}</td><td class="num">${fmtNum(r.l3)}</td>
      <td class="num">${r.pallets ?? ''}</td><td class="num">${r.weight ? r.weight.toLocaleString() : ''}</td>
      <td class="admin-only" style="text-align:right;white-space:nowrap">
        ${r.src === 'manual' ? `<button class="icon" data-sched="${r.id}" title="Schedule onto calendar" style="color:var(--ob-sched)">📅</button>` : ''}
        <button class="icon" data-edit="${idKey}" title="Edit" style="color:var(--txt2)">✎</button>
        <button class="icon" data-del="${idKey}" title="Delete shipment">✕</button></td></tr>`;
  });
  html += `<tr class="total-row"><td class="admin-only"></td><td colspan="4">Pending total (${active.length} of ${rows.length} rows)${wipTotal > 0 ? ` · ${fmtNum(wipTotal)} hrs in progress` : ''}</td><td class="num">${fmtNum(tot.l1)}</td><td class="num">${fmtNum(tot.l2)}</td><td class="num">${fmtNum(tot.l3)}</td><td colspan="2" class="admin-only"></td><td></td></tr></tbody>`;
  $('#inboundTbl').innerHTML = html;
  if (typeof enableInboundDrag === 'function') enableInboundDrag();
}

$('#inboundTbl').addEventListener('click', e => {
  if (role !== 'admin') return;
  const chk = e.target.closest('[data-chk]');
  if (chk) {
    const [kind, idRaw] = chk.dataset.chk.split(':');
    if (kind === 'cal') {
      const ev = events.find(x => String(x.id) === idRaw);
      if (ev) { ev.completed = chk.checked; void db.upsertEvent(ev); }
    } else {
      const m = manualInbound.find(x => String(x.id) === idRaw);
      if (m) { m.completed = chk.checked; void db.upsertManualInbound(m, manualInbound.indexOf(m)); }
    }
    renderInbound();
    return;
  }
  const schedBtn = e.target.closest('[data-sched]');
  if (schedBtn) { openEventFromManual(schedBtn.dataset.sched); return; }
  const editBtn = e.target.closest('[data-edit]');
  if (editBtn) {
    const [kind, idRaw] = editBtn.dataset.edit.split(':');
    if (kind === 'cal') openEvent(+idRaw);
    else openManualInbound(idRaw);
    return;
  }
  const b = e.target.closest('[data-del]'); if (!b) return;
  const [kind, idRaw] = b.dataset.del.split(':');
  if (kind === 'man') {
    void db.deleteManualInbound(Number(idRaw));
    manualInbound = manualInbound.filter(m => String(m.id) !== idRaw);
    renderInbound();
  } else {
    const ev = events.find(e => String(e.id) === idRaw);
    const name = ev && ev.ship ? ev.ship : 'this shipment';
    if (confirm(`"${name}" is a calendar event. Deleting it here will also remove it from the calendar. Continue?`)) {
      void db.deleteEvent(Number(idRaw));
      events = events.filter(e => String(e.id) !== idRaw);
      renderAll();
    }
  }
});
$('#srcFilter').addEventListener('change', renderInbound);
$('#shipSearch').addEventListener('input', renderInbound);

// ===== Manual inbound modal =====
let editingManualId = null;
function openManualInbound(id) {
  editingManualId = id ? String(id) : null;
  const m = id ? manualInbound.find(x => String(x.id) === String(id)) : null;
  $('#inOverlay').querySelector('h3').textContent = m ? 'Edit inbound row' : 'Add manual inbound row';
  $('#inShip').value = m ? (m.ship || '') : '';
  $('#inPO').value = m ? (m.po || '') : '';
  $('#inL1').value = m ? fmtNum(m.l1) : '';
  $('#inL2').value = m ? fmtNum(m.l2) : '';
  $('#inL3').value = m ? fmtNum(m.l3) : '';
  $('#inPallets').value = m && m.pallets != null ? m.pallets : '';
  $('#inWeight').value = m && m.weight != null ? m.weight : '';
  $('#inOverlay').classList.add('on');
}
$('#addInboundBtn').onclick = () => openManualInbound(null);
$('#inCancel').onclick = () => $('#inOverlay').classList.remove('on');
$('#inSave').onclick = () => {
  const num = v => v === '' ? null : parseFloat(v);
  const data = {
    ship: $('#inShip').value.trim(),
    po: $('#inPO').value.trim(),
    l1: num($('#inL1').value) || 0,
    l2: num($('#inL2').value) || 0,
    l3: num($('#inL3').value) || 0,
    pallets: num($('#inPallets').value),
    weight: num($('#inWeight').value),
  };
  let saved;
  if (editingManualId) {
    const m = manualInbound.find(m => String(m.id) === editingManualId);
    if (m) { Object.assign(m, data); saved = m; }
  } else {
    saved = { id: Date.now(), ...data };
    manualInbound.push(saved);
  }
  if (saved) void db.upsertManualInbound(saved, manualInbound.indexOf(saved));
  editingManualId = null;
  ['#inShip', '#inPO', '#inL1', '#inL2', '#inL3', '#inPallets', '#inWeight'].forEach(s => $(s).value = '');
  $('#inOverlay').classList.remove('on');
  renderInbound();
};
```

### T.7 — Completed ARCs: render + undo + delete (two-click armed) + shipped toggle + pallet override

```ts
function renderCompleted() {
  let html = '<thead><tr><th>Shipment</th><th>ARC</th><th class="num">Pallets</th><th>Completed at</th><th>Shipped out</th><th class="admin-only"></th></tr></thead><tbody>';
  if (!completed.length)
    html += '<tr><td colspan="6" style="color:var(--txt3)">No completed ARCs yet. Mark all of an ARC\'s lines done in the Posted tab.</td></tr>';
  completed.slice().reverse().forEach((c, ri) => {
    const idx = completed.length - 1 - ri;  // real index into completed[]
    const pal = getArcPallets(c.ship, c.arc);
    const onTruck = assignedToTruck(c.ship, c.arc);
    const shipNote = c.shipped && c.shippedAt ? ` <span style="color:var(--txt3);font-size:10.5px">${c.shippedAt}</span>` : '';
    const truckNote = onTruck ? ` <span style="color:var(--ob-sched);font-size:10.5px">on ${onTruck}</span>` : '';
    const palCell = `<span class="viewer-only">${fmtNum(pal)}</span><input class="admin-only hrs-edit" type="number" step="0.01" min="0" data-cpal="${arcKey(c.ship, c.arc)}" value="${fmtNum(pal)}" style="width:72px;padding:4px 6px;text-align:right" title="Actual finished pallet count (replaces the estimate everywhere)">`;
    html += `<tr class="${c.shipped ? 'ib-done' : ''}"><td>${c.ship}</td><td>${c.arc}</td><td class="num">${palCell}</td><td style="color:var(--txt2)">${c.completedAt}</td>
      <td style="text-align:center"><input type="checkbox" data-shipped="${idx}" ${c.shipped ? 'checked' : ''} title="Mark shipped — removes pallets from floor count">${shipNote}${truckNote}</td>
      <td class="admin-only" style="text-align:right;white-space:nowrap">${(!c.shipped && !onTruck && Array.isArray(c.rows) && c.rows.length) ? `<button class="icon" data-undoc="${idx}" title="Undo complete — send this ARC back to Posted hours" style="color:var(--ok);margin-right:4px">↩</button>` : ''}<button class="icon" data-delc="${idx}" title="Delete this completed record (testing / fix mistakes)" style="color:var(--danger)${armedDel === idx ? ';font-weight:700;font-size:11px' : ''}">${armedDel === idx ? 'click again ✕' : '✕'}</button></td></tr>`;
  });
  html += '</tbody>';
  $('#completedTbl').innerHTML = html;
}
let armedDel = null;  // idx of the completed row armed for deletion

$('#completedTbl').addEventListener('click', e => {
  if (role !== 'admin') return;
  // Undo complete: rebuild the ARC's line rows back into Posted hours and drop the completed record.
  const undo = e.target.closest('[data-undoc]');
  if (undo) {
    const ci = +undo.dataset.undoc;
    const c = completed[ci];
    if (!c || !Array.isArray(c.rows)) return;
    if (c.shipped || assignedToTruck(c.ship, c.arc)) return;  // safety: don't undo shipped/committed
    c.rows.forEach(row => {
      posted[row.line] = posted[row.line] || [];
      const rebuilt = { id: row.id, ship: row.ship, arc: row.arc, hrs: row.hrs };
      posted[row.line].push(rebuilt);
      void db.upsertPostedRow(Number(row.line) as 1|2|3, rebuilt, posted[row.line].length - 1);
    });
    if (c._dbId != null) void db.deleteCompleted(c._dbId);
    completed.splice(ci, 1);
    armedDel = null;
    renderAll();
    return;
  }
  const del = e.target.closest('[data-delc]');
  if (!del) return;
  const i = +del.dataset.delc;
  const c = completed[i];
  if (!c) return;
  if (armedDel !== i) {
    armedDel = i;
    renderCompleted();
    return;
  }
  const k = arcKey(c.ship, c.arc);
  if (c._dbId != null) void db.deleteCompleted(c._dbId);
  if (arcPallets[k] != null) void db.deleteArcPalletsByKey(k);
  completed.splice(i, 1);
  delete arcPallets[k];
  armedDel = null;
  renderAll();
});

$('#completedTbl').addEventListener('change', e => {
  if (role !== 'admin') return;
  // Pallet override — replaces the estimate everywhere (dock, trucks, projection).
  const cpal = e.target.closest('[data-cpal]');
  if (cpal) {
    const k = cpal.dataset.cpal;
    const v = parseFloat(cpal.value);
    if (isNaN(v) || v < 0) { cpal.value = fmtNum(arcPallets[k] || 0); return; }
    arcPallets[k] = v;
    void db.setArcPalletsCount(k, v);
    renderAll();
    return;
  }
  const chk = e.target.closest('[data-shipped]');
  if (chk) {
    const i = +chk.dataset.shipped;
    if (completed[i]) {
      completed[i].shipped = chk.checked;
      completed[i].shippedAt = chk.checked ? getNow().toLocaleString() : null;
      if (completed[i]._dbId != null)
        void db.updateCompletedShipped(completed[i]._dbId, completed[i].shipped, completed[i].shippedAt ?? null);
      renderAll();
    }
  }
});
```

### T.8 — Reset button

```ts
$('#resetBtn').onclick = async () => {
  if (confirm('Clear all saved data and reload the original demo data? This cannot be undone.')) {
    try { await db.resetAll(); } catch (e) { /* swallow */ }
    location.reload();
  }
};
```

### T.9 — Additional module-level state the appendices reference

These `let` bindings live at the top of `lib/calendar/calendar.ts`. They're referenced by multiple appendices (T.1–T.8 above, plus M for boot). Declare them once at module scope before any handler.

```ts
// Reference date + calendar cursor
const today = new Date();

// Runtime state
let events: PrototypeEvent[] = [];
let manualInbound: ManualInbound[] = [];
let posted: PrototypeState['posted'] = { 1: [], 2: [], 3: [] };
let completed: CompletedArc[] = [];
let arcPallets: Record<string, number> = {};
let queueCount = 0;
let queueUpdated: string | null = null;
let dockPallets = 0;
let dockUpdated: string | null = null;

// UI state
let role: 'admin' | 'viewer' = 'admin';
let calRef = new Date(today.getFullYear(), today.getMonth(), 1);
let editingEvId: number | null = null;
let promoteManualId: string | null = null;
let linkedPlanId: string | null = null;
let editingTruckArcs: string[] = [];
let dragActive = false, dragLine: string | null = null, dragId: string | null = null;
let nowOverride: Date | null = null;

// Small DOM helpers (used everywhere)
const $ = (s: string) => document.querySelector(s) as any;
const $$ = (s: string) => document.querySelectorAll(s) as any;

// Constants
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
```

### T.10 — Tab switcher (referenced by every panel)

```ts
function switchTab(t: string) {
  armedDel = null;  // clear any pending delete confirmation when leaving the tab
  $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  $$('.panel').forEach(p => p.classList.remove('on'));
  $('#panel-' + t).classList.add('on');
  renderAll();
}
$('#tabs').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (b) switchTab(b.dataset.tab);
});
```

### T.11 — Role toggle

```ts
$('#roleToggle').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  role = b.dataset.role;
  $$('#roleToggle button').forEach(x => x.classList.toggle('on', x === b));
  $('#app').classList.toggle('admin', role === 'admin');
  if (role !== 'admin') {
    if ($('#panel-completed').classList.contains('on')) switchTab('cal');
    ['#evOverlay', '#inOverlay'].forEach(s => $(s).classList.remove('on'));
  }
  renderAll();
});
```

---

**That completes the rebuild.** Every render function, every event handler, every modal, every drag path, every cascade — verbatim. The receiving agent's only job is now: paste each appendix into its target file (per Appendix O), run the tests, push to a branch, deploy. No logic to invent. No behavior to guess.

---

*End of spec + appendices. Every code snippet above is verbatim from the running production app. If you're the rebuild agent and you're unsure whether something is intentional, assume it is — the source has been through months of production traffic and every quirk is load-bearing.*
