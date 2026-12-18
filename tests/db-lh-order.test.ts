import { describe, it, expect, beforeEach, vi } from 'vitest';

// setLineHoursItemOrder (full floor reorder) and updateLineHoursItemSortOrder (new-Current stamp)
// must touch ONLY sort_order — never a full-row upsert — same stale-copy-avoidance reason as
// updateLineHoursItemHold/updateLineHoursItemDate (see tests/db-hold-until.test.ts).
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
  };
  return q;
}

vi.mock('../lib/supabase', () => ({
  getSupabase: () => ({
    from: (name: string) => {
      if (name === 'line_hours_items') return makeItemsQuery();
      throw new Error(`unexpected table: ${name}`);
    },
  }),
}));

import { setLineHoursItemOrder, updateLineHoursItemSortOrder } from '../lib/db';

beforeEach(() => {
  updateCalls.length = 0;
  rejectError = null;
});

describe('setLineHoursItemOrder', () => {
  it('sends one PATCH per row with exactly sort_order, filtered by id, matching array position', async () => {
    await setLineHoursItemOrder(['c3', 'c2', 'c1']);
    expect(updateCalls).toHaveLength(3);
    updateCalls.forEach((call, i) => {
      expect(Object.keys(call.row)).toEqual(['sort_order']);
    });
    expect(updateCalls.map((c) => c.row.sort_order)).toEqual([0, 1, 2]);
    expect(updateCalls.map((c) => c.eqCol)).toEqual(['id', 'id', 'id']);
    expect(updateCalls.map((c) => c.eqVal)).toEqual(['c3', 'c2', 'c1']);
  });

  it('is a no-op for an empty list', async () => {
    await setLineHoursItemOrder([]);
    expect(updateCalls).toHaveLength(0);
  });

  it('throws and dispatches a save-failed event if any row fails', async () => {
    rejectError = { message: 'boom' };
    const handler = vi.fn();
    window.addEventListener('arc-ops-save-failed', handler);
    await expect(setLineHoursItemOrder(['c1', 'c2'])).rejects.toBeTruthy();
    expect(handler).toHaveBeenCalledTimes(1);
    window.removeEventListener('arc-ops-save-failed', handler);
  });
});

describe('updateLineHoursItemSortOrder', () => {
  it('sends a PATCH payload with exactly sort_order, filtered by id', async () => {
    await updateLineHoursItemSortOrder('p1', 7);
    expect(updateCalls).toHaveLength(1);
    const call = updateCalls[0];
    expect(Object.keys(call.row)).toEqual(['sort_order']);
    expect(call.row).toEqual({ sort_order: 7 });
    expect(call.eqCol).toBe('id');
    expect(call.eqVal).toBe('p1');
  });

  it('throws and dispatches a save-failed event on error', async () => {
    rejectError = { message: 'boom' };
    const handler = vi.fn();
    window.addEventListener('arc-ops-save-failed', handler);
    await expect(updateLineHoursItemSortOrder('p2', 3)).rejects.toBeTruthy();
    expect(handler).toHaveBeenCalledTimes(1);
    window.removeEventListener('arc-ops-save-failed', handler);
  });
});
