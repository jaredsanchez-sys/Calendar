import { describe, it, expect, beforeEach, vi } from 'vitest';

// In-memory stand-in for the two Supabase tables these tests touch. Deliberately tiny:
// it only implements the query shapes lib/db.ts actually issues.
type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = { app_state: [], events: [] };

function makeQuery(name: string) {
  // Tables loadAll touches but these tests don't populate (manual_inbound, posted_rows, …)
  // just answer empty.
  const rows = () => (tables[name] ||= []);
  const filters: Array<[string, unknown]> = [];
  const matches = (r: Row) => filters.every(([k, v]) => r[k] === v);

  const q: Record<string, any> = {
    select() {
      return q;
    },
    eq(col: string, val: unknown) {
      filters.push([col, val]);
      return q;
    },
    neq() {
      return q;
    },
    order() {
      return q;
    },
    limit() {
      return q;
    },
    maybeSingle() {
      return Promise.resolve({ data: rows().find(matches) ?? null, error: null });
    },
    // Supabase builders are thenable — `await sb.from(x).select('*').order(...)` resolves
    // to {data, error} without a terminal call.
    then(onOk: (v: unknown) => unknown, onErr?: (e: unknown) => unknown) {
      return Promise.resolve({ data: rows().filter(matches), error: null }).then(onOk, onErr);
    },
    update(patch: Row) {
      const target = { ...q, then: undefined };
      const run = () => {
        rows()
          .filter(matches)
          .forEach((r) => Object.assign(r, patch));
        return { data: null, error: null };
      };
      // `update(...).eq(...)` — the eq comes after, so defer until awaited.
      return {
        ...target,
        eq(col: string, val: unknown) {
          filters.push([col, val]);
          return Promise.resolve(run());
        },
      };
    },
    upsert(row: Row | Row[]) {
      const incoming = Array.isArray(row) ? row : [row];
      incoming.forEach((r) => {
        const i = rows().findIndex((x) => x.id === r.id);
        if (i >= 0) rows()[i] = { ...rows()[i], ...r };
        else rows().push({ ...r });
      });
      return Promise.resolve({ data: null, error: null });
    },
    delete() {
      return {
        eq(col: string, val: unknown) {
          tables[name] = rows().filter((r) => r[col] !== val);
          return Promise.resolve({ data: null, error: null });
        },
        neq() {
          return Promise.resolve({ data: null, error: null });
        },
      };
    },
  };
  return q;
}

vi.mock('../lib/supabase', () => ({
  getSupabase: () => ({
    from: (name: string) => makeQuery(name),
  }),
}));

import {
  getShowHoursTracker,
  setShowHoursTracker,
  loadAll,
  upsertEvent,
  deleteEvent,
} from '../lib/db';

beforeEach(() => {
  tables.app_state = [
    {
      id: 1,
      queue_count: 0,
      queue_updated: null,
      dock_pallets: 0,
      dock_updated: null,
      show_hours_tracker: false,
      data_updated_at: '2026-08-31T00:00:00.000Z',
    },
  ];
  tables.events = [];
});

describe('app_state.show_hours_tracker round-trip', () => {
  it('defaults to false', async () => {
    expect(await getShowHoursTracker()).toBe(false);
  });

  it('writes true and reads it back', async () => {
    await setShowHoursTracker(true);
    expect(await getShowHoursTracker()).toBe(true);
  });

  it('writes false again and reads it back', async () => {
    await setShowHoursTracker(true);
    await setShowHoursTracker(false);
    expect(await getShowHoursTracker()).toBe(false);
  });

  it('bumps data_updated_at so other browsers notice on their next poll', async () => {
    const before = tables.app_state[0].data_updated_at;
    await setShowHoursTracker(true);
    expect(tables.app_state[0].data_updated_at).not.toBe(before);
  });

  it('loadAll surfaces it, and defaults to false when the column is missing', async () => {
    await setShowHoursTracker(true);
    expect((await loadAll()).showHoursTracker).toBe(true);

    delete tables.app_state[0].show_hours_tracker; // migration 03 not run yet
    expect((await loadAll()).showHoursTracker).toBe(false);
  });
});

describe('tent pole event rows', () => {
  const blackFriday = {
    id: 900,
    type: 'tentpole',
    isTentPole: true,
    date: '2026-11-28',
    endDate: '2026-12-01',
    cutoffDate: '2026-11-20',
    ship: 'Black Friday',
  };

  it('creation writes is_tent_pole / end_date / cutoff_date', async () => {
    await upsertEvent(blackFriday);
    expect(tables.events).toHaveLength(1);
    expect(tables.events[0]).toMatchObject({
      id: 900,
      type: 'tentpole',
      date: '2026-11-28',
      ship: 'Black Friday',
      is_tent_pole: true,
      end_date: '2026-12-01',
      cutoff_date: '2026-11-20',
    });
  });

  it('round-trips back through loadAll unchanged', async () => {
    await upsertEvent(blackFriday);
    const [ev] = (await loadAll()).events;
    expect(ev).toMatchObject({
      id: 900,
      type: 'tentpole',
      date: '2026-11-28',
      endDate: '2026-12-01',
      cutoffDate: '2026-11-20',
      isTentPole: true,
      ship: 'Black Friday',
    });
  });

  it('a tent pole with no cut-off stores null rather than dropping the column', async () => {
    await upsertEvent({ ...blackFriday, cutoffDate: null });
    expect(tables.events[0].cutoff_date).toBeNull();
    expect(tables.events[0].is_tent_pole).toBe(true);
  });

  it('ordinary events omit the tent pole columns entirely', async () => {
    // Keeps event saves working on a database where 02_tent_poles.sql has not been run.
    await upsertEvent({ id: 5, type: 'inbound', date: '2026-11-28', ship: 'Mantis', l1: 4 });
    expect(tables.events[0]).not.toHaveProperty('is_tent_pole');
    expect(tables.events[0]).not.toHaveProperty('end_date');
    expect(tables.events[0]).not.toHaveProperty('cutoff_date');
  });

  it('converting a tent pole to an ordinary event clears the flag and both dates', async () => {
    await upsertEvent(blackFriday);
    await upsertEvent({
      id: 900,
      type: 'inbound',
      date: '2026-11-28',
      ship: 'Black Friday',
      isTentPole: false,
      endDate: null,
      cutoffDate: null,
    });
    expect(tables.events[0]).toMatchObject({
      type: 'inbound',
      is_tent_pole: false,
      end_date: null,
      cutoff_date: null,
    });
    expect((await loadAll()).events[0].isTentPole).toBeUndefined();
  });

  it('deleting a tent pole removes the row', async () => {
    await upsertEvent(blackFriday);
    await deleteEvent(900);
    expect(tables.events).toHaveLength(0);
    expect((await loadAll()).events).toHaveLength(0);
  });
});
