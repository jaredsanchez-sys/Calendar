import { describe, it, expect, beforeEach, vi } from 'vitest';

// updateLineHoursItemDate must touch ONLY date/updated_by/updated_at — never the rest of the
// row (hours, done, note, etc). This is what lets the calendar write-through update a shipment's
// incoming date without clobbering a stale tab's copy of its hours (see lib/prototype.ts's
// lhHandleEventDateWriteThrough).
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

import { updateLineHoursItemDate } from '../lib/db';

beforeEach(() => {
  updateCalls.length = 0;
  rejectError = null;
});

describe('updateLineHoursItemDate', () => {
  it('sends a PATCH payload with exactly date, updated_by and updated_at, filtered by id', async () => {
    await updateLineHoursItemDate('it1', '2026-11-25T19:00:00.000Z', 'Calendar', '2026-11-15T12:00:00.000Z');
    expect(updateCalls).toHaveLength(1);
    const call = updateCalls[0];
    expect(Object.keys(call.row).sort()).toEqual(['date', 'updated_at', 'updated_by']);
    expect(call.row).toEqual({
      date: '2026-11-25T19:00:00.000Z',
      updated_by: 'Calendar',
      updated_at: '2026-11-15T12:00:00.000Z',
    });
    expect(call.eqCol).toBe('id');
    expect(call.eqVal).toBe('it1');
  });

  it('allows writing a null date', async () => {
    await updateLineHoursItemDate('it2', null, 'Calendar', '2026-11-15T12:00:00.000Z');
    expect(updateCalls[0].row.date).toBeNull();
  });

  it('throws and dispatches a save-failed event on error', async () => {
    rejectError = { message: 'boom' };
    const handler = vi.fn();
    window.addEventListener('arc-ops-save-failed', handler);
    await expect(
      updateLineHoursItemDate('it3', '2026-11-25T19:00:00.000Z', 'Calendar', '2026-11-15T12:00:00.000Z')
    ).rejects.toBeTruthy();
    expect(handler).toHaveBeenCalledTimes(1);
    window.removeEventListener('arc-ops-save-failed', handler);
  });
});
