import { describe, it, expect, beforeEach, vi } from 'vitest';

// updateLineHoursItemHold must touch ONLY hold_until/hold_reason/updated_by/updated_at — never
// the rest of the row. Same stale-copy-avoidance reason as updateLineHoursItemDate. The hold UI
// must use ONLY this function, never the full-row upsertLineHoursItem.
type Row = Record<string, unknown>;
const updateCalls: Array<{ row: Row; eqCol: string; eqVal: unknown }> = [];
let rejectError: unknown = null;

function makeItemsQuery() {
  const q: Record<string, any> = {
    update(row: Row) {
      updateCalls.push({ row, eqCol: '', eqVal: undefined });
      return {
        eq(col: string, val: unknown) {
          updateCalls[updateCalls.length - 1].eqCol = col;
          updateCalls[updateCalls.length - 1].eqVal = val;
          return Promise.resolve({ data: null, error: rejectError });
        },
      };
    },
    select() {
      return q;
    },
    order() {
      return q;
    },
    then(onOk: (v: unknown) => unknown, onErr?: (e: unknown) => unknown) {
      return Promise.resolve({ data: items, error: null }).then(onOk, onErr);
    },
  };
  return q;
}

let items: Row[] = [];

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

import { updateLineHoursItemHold, isHoldColumnsMissing, loadLineHoursData } from '../lib/db';

beforeEach(() => {
  updateCalls.length = 0;
  rejectError = null;
  items = [];
});

describe('updateLineHoursItemHold', () => {
  it('sends a PATCH payload with exactly hold_until, hold_reason, updated_by and updated_at, filtered by id', async () => {
    await updateLineHoursItemHold('it1', '2026-11-25T19:00:00.000Z', 'listings not live', 'Jared', '2026-11-15T12:00:00.000Z');
    expect(updateCalls).toHaveLength(1);
    const call = updateCalls[0];
    expect(Object.keys(call.row).sort()).toEqual(['hold_reason', 'hold_until', 'updated_at', 'updated_by']);
    expect(call.row).toEqual({
      hold_until: '2026-11-25T19:00:00.000Z',
      hold_reason: 'listings not live',
      updated_by: 'Jared',
      updated_at: '2026-11-15T12:00:00.000Z',
    });
    expect(call.eqCol).toBe('id');
    expect(call.eqVal).toBe('it1');
  });

  it('allows clearing a hold with nulls', async () => {
    await updateLineHoursItemHold('it2', null, null, 'Jared', '2026-11-15T12:00:00.000Z');
    expect(updateCalls[0].row.hold_until).toBeNull();
    expect(updateCalls[0].row.hold_reason).toBeNull();
  });

  it('throws and dispatches a save-failed event on error', async () => {
    rejectError = { message: 'boom' };
    const handler = vi.fn();
    window.addEventListener('arc-ops-save-failed', handler);
    await expect(
      updateLineHoursItemHold('it3', '2026-11-25T19:00:00.000Z', null, 'Jared', '2026-11-15T12:00:00.000Z')
    ).rejects.toBeTruthy();
    expect(handler).toHaveBeenCalledTimes(1);
    window.removeEventListener('arc-ops-save-failed', handler);
  });

  it('marks hold columns missing on PGRST204/42703, surfacing the "run 09_hold_until.sql" state', async () => {
    rejectError = { code: 'PGRST204', message: "Could not find the 'hold_until' column of 'line_hours_items' in the schema cache" };
    await expect(
      updateLineHoursItemHold('it4', '2026-11-25T19:00:00.000Z', null, 'Jared', '2026-11-15T12:00:00.000Z')
    ).rejects.toBeTruthy();
    expect(isHoldColumnsMissing()).toBe(true);
  });
});

describe('loadLineHoursData — hold column detection', () => {
  it('treats rows lacking the hold_until key as missing (run 09_hold_until.sql)', async () => {
    items = [
      { id: 'it5', name: 'EA 916', type: 'PO', date: null, l1: 2, l2: 0, l3: 0, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: '2026-11-15T12:00:00.000Z', note: null, sort_order: 0 },
    ];
    const { items: loaded } = await loadLineHoursData();
    expect(loaded[0]).not.toHaveProperty('hold_until');
    expect(isHoldColumnsMissing()).toBe(true);
  });

  it('surfaces hold_until/hold_reason (including null) once the columns are present', async () => {
    items = [
      { id: 'it6', name: 'SF 910', type: 'PO', date: null, l1: 2, l2: 0, l3: 0, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: '2026-11-15T12:00:00.000Z', note: null, sort_order: 0, hold_until: '2026-11-25T19:00:00.000Z', hold_reason: 'listings not live' },
    ];
    const { items: loaded } = await loadLineHoursData();
    expect(loaded[0].hold_until).toBe('2026-11-25T19:00:00.000Z');
    expect(loaded[0].hold_reason).toBe('listings not live');
    expect(isHoldColumnsMissing()).toBe(false);
  });
});
