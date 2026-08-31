# TASK — ARC Ops Phase 1 Build

## Goal

Take the working single-file prototype at `reference/arc-ops-prototype.html` and produce a deployable Next.js 15 app at `~/neatohive/projects/arc-ops/` that:

1. **Preserves the prototype's logic verbatim.** Calendar, posted hours, completed ARCs, ARC pallets, the scheduling engine, the bid marker, the rename migration — all of it. The prototype's JS has been verified across edge cases and must not be rewritten.
2. **Replaces localStorage with a Supabase Postgres backend** so multiple devices on the same URL see the same data.
3. **Auth: NONE.** Anyone with the URL can read and write. The admin/viewer toggle is client-side honor-system, exactly as in the prototype. Supabase RLS = open all on every table.
4. **Seeds Supabase from `reference/seed-data.json`** (a real backup) so the deployed app boots with real data.
5. **Stops short of the actual deploy.** Build, schema file, seed script, and tests must all be ready; the deploy step happens separately under human supervision.

## Inputs (DO NOT MODIFY)

- `reference/arc-ops-prototype.html` — the source of truth. Every behavior in this file must work identically in the Next.js app.
- `reference/seed-data.json` — the backup data. Will be loaded into Supabase by the seed script.

## Stack

- Next.js 15 (App Router, TypeScript strict)
- React 18
- Supabase JS client (`@supabase/supabase-js`)
- Vitest + jsdom for tests
- No CSS framework — copy the prototype's `<style>` block verbatim into a CSS file.
- No state management library — the prototype manages its own state in module-level `let` bindings; preserve that pattern.

## Project structure

```
~/neatohive/projects/arc-ops/
├── docs/TASK.md                 (this file)
├── reference/
│   ├── arc-ops-prototype.html
│   └── seed-data.json
├── app/
│   ├── layout.tsx               (minimal HTML shell)
│   ├── page.tsx                 (client component, mounts the prototype logic)
│   └── globals.css              (verbatim copy of prototype's <style> contents)
├── lib/
│   ├── prototype.ts             (verbatim copy of prototype's <script> contents,
│   │                             with localStorage swapped for db calls)
│   ├── schedule.ts              (the scheduling engine — SCHEDULE, advanceWithinDay,
│   │                             calcFinish, fmtClock — extracted for unit testing)
│   ├── db.ts                    (Supabase data layer; see "DB layer" below)
│   └── supabase.ts              (createClient singleton)
├── supabase/
│   └── schema.sql               (full schema with RLS policies)
├── scripts/
│   └── seed.ts                  (loads reference/seed-data.json into Supabase)
├── tests/
│   ├── schedule.test.ts         (scheduling engine edge cases)
│   ├── bid-marker.test.ts       (bid date computation)
│   └── pallet-lifecycle.test.ts (three-state pallet math)
├── .env.local                   (gitignored; placeholder values, see below)
├── .env.local.example           (committed; documents required vars)
├── .gitignore
├── next.config.ts
├── tsconfig.json
├── package.json
└── README.md
```

## How to lift the prototype

The prototype is one HTML file with `<style>`, `<body>`, and `<script>` sections. Lift each in this order:

1. **`<style>` contents** → `app/globals.css`, verbatim. Import in `app/layout.tsx`.
2. **`<body>` contents** (the whole `<div class="wrap" id="app">…` block plus the modal overlays) → store as a constant string in `app/page.tsx` and render via `dangerouslySetInnerHTML`. **DO NOT React-ify the JSX.** The prototype manipulates the DOM directly; preserving the raw HTML keeps the existing `document.querySelector` calls working.
3. **`<script>` contents** → `lib/prototype.ts`, verbatim. Export one function: `export function initApp(): void`. Inside `initApp`, run everything the original script ran top-to-bottom (event listeners, `loadPersisted()`, `tickClock()`, `renderAll()`).
4. **Inside `lib/prototype.ts`:** replace the four localStorage touch points only:
   - `localStorage.setItem(LS_KEY, JSON.stringify({...}))` inside `persist()` → call `await db.saveAll({events, manualInbound, posted, completed, arcPallets, queueCount, queueUpdated})`. Make `persist` async; await on all callers OK to leave as fire-and-forget (debounce internally).
   - `localStorage.getItem(LS_KEY)` inside `loadPersisted()` → `await db.loadAll()`. Make `loadPersisted` async.
   - `localStorage.removeItem(LS_KEY)` inside the Reset button handler → `await db.resetAll()`.
   - The Import button handler that calls `localStorage.removeItem` → same `db.resetAll()` then write the imported payload.
5. **Add focus-poll sync:** after `initApp` runs, install a `window` focus listener and a 30-second `setInterval` that calls `db.loadAll()` and re-renders. If incoming data is newer than what's locally held (use a `data_updated_at` timestamp on `app_state` row), replace local state and call `renderAll()`. Do not stomp local edits in progress — if a user is currently typing (`isTypingPosted()` returns true) or dragging, skip the refresh until idle.

`app/page.tsx`:

```tsx
'use client';
import { useEffect } from 'react';
import { PROTOTYPE_BODY_HTML } from '@/lib/prototype-body';
import { initApp } from '@/lib/prototype';

export default function Page() {
  useEffect(() => { initApp(); }, []);
  return <div dangerouslySetInnerHTML={{ __html: PROTOTYPE_BODY_HTML }} />;
}
```

Put `PROTOTYPE_BODY_HTML` in its own file (`lib/prototype-body.ts`) — keeping the giant HTML string out of `page.tsx` keeps the page file readable.

## Supabase schema (`supabase/schema.sql`)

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

-- Trigger to bump app_state.data_updated_at on any mutation in the above tables
create or replace function bump_data_updated_at() returns trigger as $$
begin
  update app_state set data_updated_at = now() where id = 1;
  return null;
end; $$ language plpgsql;

create trigger events_bump after insert or update or delete on events for each statement execute function bump_data_updated_at();
create trigger manual_inbound_bump after insert or update or delete on manual_inbound for each statement execute function bump_data_updated_at();
create trigger posted_rows_bump after insert or update or delete on posted_rows for each statement execute function bump_data_updated_at();
create trigger arc_pallets_bump after insert or update or delete on arc_pallets for each statement execute function bump_data_updated_at();
create trigger completed_arcs_bump after insert or update or delete on completed_arcs for each statement execute function bump_data_updated_at();

-- RLS: open all (no auth — anyone with anon key can read/write)
alter table app_state       enable row level security;
alter table events          enable row level security;
alter table manual_inbound  enable row level security;
alter table posted_rows     enable row level security;
alter table arc_pallets     enable row level security;
alter table completed_arcs  enable row level security;

create policy "open all" on app_state       for all using (true) with check (true);
create policy "open all" on events          for all using (true) with check (true);
create policy "open all" on manual_inbound  for all using (true) with check (true);
create policy "open all" on posted_rows     for all using (true) with check (true);
create policy "open all" on arc_pallets     for all using (true) with check (true);
create policy "open all" on completed_arcs  for all using (true) with check (true);
```

## DB layer (`lib/db.ts`)

Interface — keep the surface small and match the prototype's data shape so the swap is mechanical.

```ts
export type PrototypeState = {
  events: Event[];
  manualInbound: ManualInbound[];
  posted: { 1: PostedRow[]; 2: PostedRow[]; 3: PostedRow[] };
  completed: CompletedArc[];
  arcPallets: Record<string, number>;
  queueCount: number;
  queueUpdated: string | null;
  dataUpdatedAt: string; // ISO timestamp from app_state row
};

export async function loadAll(): Promise<PrototypeState>;
export async function saveAll(state: Omit<PrototypeState, 'dataUpdatedAt'>): Promise<void>;
export async function resetAll(replaceWith?: Partial<PrototypeState>): Promise<void>;
```

Implementation notes:
- `saveAll` is a full rewrite — DELETE all rows from each table, INSERT new ones. Simpler than diffing and acceptable at this scale (<100 rows per table).
- Debounce internally: if `saveAll` is called rapidly, coalesce into one network round-trip every ~500ms. Use a simple "trailing timer" pattern.
- Field name translation: prototype uses camelCase, DB uses snake_case. Map in db.ts.
- The `_bid` flag in prototype JS = `is_bid` column in DB.
- The `truckArcs` array in JS = `truck_arcs` text[] in DB.
- `posted` is a `{1, 2, 3}` keyed object; flatten to rows with `line` column for storage, group on load.
- Preserve sort order on `posted_rows` (drag-to-reorder) and `manual_inbound` (drag order) via `sort_order` column.

## Env vars

`.env.local.example` (commit this):
```
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJ...
SUPABASE_SERVICE_ROLE_KEY=eyJ...   # for seed script only; never imported in client code
```

`.env.local` (gitignored): write the same keys with placeholder values. Real values are injected at deploy time by the human.

## Seed script (`scripts/seed.ts`)

- Read `reference/seed-data.json`
- Use `SUPABASE_SERVICE_ROLE_KEY` (NOT anon — needs to bypass RLS for clean truncate+insert)
- Truncate all six tables, then bulk insert from the backup
- Map fields the same way `db.ts` does
- Print row counts on completion

Run via: `npx tsx scripts/seed.ts`

## Tests (Vitest + jsdom)

Three test files. Each must pass before this task is complete.

### `tests/schedule.test.ts`
Test `calcFinish` (lifted to `lib/schedule.ts`):
- Zero hours → finishes immediately at start time
- 5h at Mon 09:00 → finishes Mon 14:00 (exact, accounting for 10-min breaks at 10:20 and lunch span)
- A build that spans Mon-Thu boundary at 16:00 cutoff → resumes next morning at 07:00
- A build that spans Friday → Monday (Sat/Sun skipped)
- A build exactly at a break boundary (workMin reaching 0 at clock==break start) → does not get pushed past the break
- A 50h build starting Mon 09:00 → returns the correct date and time (compute by hand and assert exact match)
- Building hours `<= 0` → returns now

### `tests/bid-marker.test.ts`
Test `computeProjection` (extract to `lib/projection.ts` if helpful, or test via the prototype module):
- 0 available, 0 building → no bidDay
- 65 available (>60), nothing building → bidDay = today
- 30 available + 30 finishing Friday → bidDay = Friday (running total 60 — NOT bid, strict `>`)
- 30 available + 31 finishing Friday → bidDay = Friday (running total 61 — bid)
- 60 available + 1 finishing in 8 days → no bidDay (outside 7-day window)
- Committed pallets are NOT counted

### `tests/pallet-lifecycle.test.ts`
Test the three pallet functions:
- 5 completed ARCs, none shipped, none on trucks → `floorPalletSum` = sum of all five
- Same 5, one assigned to an unshipped truck → `floorPalletSum` excludes it, `committedPalletSum` includes it, `floorOccupancy` = sum of all 5
- Same 5, one shipped → that one drops out of both
- An ARC with `arcKey` collision after rename (merge case) → pallets merged correctly

## What NOT to do

- DO NOT React-ify the prototype's DOM logic. Keep `document.querySelector`, the `$` and `$$` helpers, and `innerHTML =` patterns intact.
- DO NOT change the scheduling engine constants, the bid marker threshold (60), the truck cap constants (28 target, 30 max), or the color scheme.
- DO NOT add features that aren't in the prototype. No realtime subscriptions. No daily email. No server-side bid recompute. Those are Phase 2.
- DO NOT deploy. No `vercel` commands. No `git push`. Local commit is fine; no remote.
- DO NOT install ESLint/Prettier/anything that auto-formats. Lift code is sensitive to whitespace.
- DO NOT change any text Jared sees in the UI. No "improvements" to button labels, tooltips, or copy.

## Done criteria

When you stop:

1. `cd ~/neatohive/projects/arc-ops && npm install && npm run build` succeeds.
2. `npx vitest run` shows all tests passing.
3. `git log` shows at least one commit with a clear message (no force-push, no remote).
4. `supabase/schema.sql` is committed and ready to paste into Supabase SQL editor.
5. `scripts/seed.ts` exists and is runnable (don't run it without creds).
6. README.md documents the deploy steps a human will run: (a) paste schema, (b) set env vars, (c) run seed script, (d) `vercel deploy`.
7. Print a clear final summary: file tree, test results, and what the next human step is.

## Verification you should run before declaring done

```
cd ~/neatohive/projects/arc-ops
npm install
npm run build      # must succeed
npx vitest run     # all tests pass
node -e "console.log(require('fs').readFileSync('lib/schedule.ts','utf8').length > 1000)"  # sanity: schedule.ts is substantial
```

If any of those fail, do not declare done. Fix and re-run.

---

End of task. Read this in full before starting work. If something here contradicts the prototype, the prototype wins — flag the contradiction in your final summary.
