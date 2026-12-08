import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { LineHoursItem } from '../lib/linehours';

// In-memory stand-in for line_hours_items, with a controllable "column not migrated yet"
// failure mode so we can exercise upsertLineHoursItem's retry-without-po_status path without
// touching a real Supabase project (supabase/08_po_status.sql must never run from a test).
type Row = Record<string, unknown>;
let items: Row[] = [];
let rejectPoStatus = false;
const upsertCalls: Row[] = [];

function makeItemsQuery() {
  const q: Record<string, any> = {
    select() {
      return q;
    },
    order() {
      return q;
    },
    then(onOk: (v: unknown) => unknown, onErr?: (e: unknown) => unknown) {
      return Promise.resolve({ data: items, error: null }).then(onOk, onErr);
    },
    upsert(row: Row) {
      upsertCalls.push(row);
      if (rejectPoStatus && 'po_status' in row) {
        return Promise.resolve({ data: null, error: { code: 'PGRST204', message: "Could not find the 'po_status' column of 'line_hours_items' in the schema cache" } });
      }
      const i = items.findIndex((x) => x.id === row.id);
      if (i >= 0) items[i] = { ...items[i], ...row };
      else items.push({ ...row });
      return Promise.resolve({ data: null, error: null });
    },
  };
  return q;
}

vi.mock('../lib/supabase', () => ({
  getSupabase: () => ({
    from: (name: string) => {
      if (name === 'line_hours_items') return makeItemsQuery();
      return {
        select() {
          return this;
        },
        order() {
          return this;
        },
        then(onOk: (v: unknown) => unknown) {
          return Promise.resolve({ data: [], error: null }).then(onOk);
        },
      };
    },
  }),
}));

import { upsertLineHoursItem, isPoStatusColumnMissing, loadLineHoursData } from '../lib/db';

function mkItem(over: Partial<LineHoursItem> & { id: string; name: string }): LineHoursItem {
  return {
    type: 'PO',
    date: null,
    hours: { 1: 1 },
    priority: false,
    done: {},
    updatedAt: '2026-11-15T12:00:00.000Z',
    updatedBy: 'Jared',
    note: '',
    ...over,
  };
}

beforeEach(() => {
  items = [];
  rejectPoStatus = false;
  upsertCalls.length = 0;
});

describe('upsertLineHoursItem — graceful handling before supabase/08_po_status.sql has been run', () => {
  it('saves po_status normally once the column exists', async () => {
    await upsertLineHoursItem(mkItem({ id: 'it1', name: 'SF 910', po_status: 'confirmed' }), 0);
    expect(items[0].po_status).toBe('confirmed');
    expect(upsertCalls).toHaveLength(1);
  });

  it('retries without po_status when the column is missing, and still saves the rest of the row', async () => {
    rejectPoStatus = true;
    await upsertLineHoursItem(mkItem({ id: 'it2', name: 'EA 916', po_status: 'tentative', hours: { 1: 3 } }), 0);
    expect(upsertCalls).toHaveLength(2);
    expect(upsertCalls[0]).toHaveProperty('po_status');
    expect(upsertCalls[1]).not.toHaveProperty('po_status');
    expect(items[0]).toMatchObject({ id: 'it2', name: 'EA 916', l1: 3 });
    expect(isPoStatusColumnMissing()).toBe(true);
  });

  it('an unrelated field edit does not drop an existing po_status once the column exists', async () => {
    await upsertLineHoursItem(mkItem({ id: 'it3', name: 'SF 910', po_status: 'confirmed' }), 0);
    await upsertLineHoursItem(mkItem({ id: 'it3', name: 'SF 910', po_status: 'confirmed', hours: { 1: 5 } }), 0);
    expect(items[0].po_status).toBe('confirmed');
    expect(items[0].l1).toBe(5);
  });

  it('loadLineHoursData treats rows lacking the po_status key as Auto (missing column)', async () => {
    items = [
      { id: 'it4', name: 'EA 916', type: 'PO', date: null, l1: 2, l2: 0, l3: 0, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: '2026-11-15T12:00:00.000Z', note: null, sort_order: 0 },
    ];
    const { items: loaded } = await loadLineHoursData();
    expect(loaded[0]).not.toHaveProperty('po_status');
    expect(isPoStatusColumnMissing()).toBe(true);
  });

  it('loadLineHoursData surfaces po_status (including null) once the column is present', async () => {
    items = [
      { id: 'it5', name: 'SF 910', type: 'PO', date: null, l1: 2, l2: 0, l3: 0, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: '2026-11-15T12:00:00.000Z', note: null, sort_order: 0, po_status: 'tentative' },
    ];
    const { items: loaded } = await loadLineHoursData();
    expect(loaded[0].po_status).toBe('tentative');
    expect(isPoStatusColumnMissing()).toBe(false);
  });
});
