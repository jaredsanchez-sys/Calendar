import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';

// listLineHoursArchive is read-only; restoreLineHoursArchive is the one write path for the
// archive — insert into line_hours_items (reusing the archived id, or a fresh one if that id was
// taken by a newer row), then a targeted update of restored_at on the archive row. Never a delete
// anywhere in this file (see lib/db.ts's comment above the archive section).

type Row = Record<string, unknown>;

const calls: {
  inserts: Array<{ table: string; row: Row }>;
  updates: Array<{ table: string; row: Row; eqCol: string; eqVal: unknown }>;
  selects: Array<{ table: string }>;
} = { inserts: [], updates: [], selects: [] };

let archiveRows: Row[] = [];
let itemsExisting: Row[] = [];
let archiveSelectError: unknown = null;

function makeArchiveTable() {
  return {
    select(_cols: string) {
      calls.selects.push({ table: 'line_hours_archive' });
      return {
        order(_col: string, _opts: unknown) {
          return Promise.resolve({ data: archiveRows, error: archiveSelectError });
        },
        eq(col: string, val: unknown) {
          return {
            maybeSingle() {
              const row = archiveRows.find((r) => r[col] === val) || null;
              return Promise.resolve({ data: row, error: null });
            },
          };
        },
      };
    },
    update(row: Row) {
      return {
        eq(col: string, val: unknown) {
          calls.updates.push({ table: 'line_hours_archive', row, eqCol: col, eqVal: val });
          const target = archiveRows.find((r) => r[col] === val);
          if (target) Object.assign(target, row);
          return Promise.resolve({ data: null, error: null });
        },
      };
    },
  };
}

function makeItemsTable() {
  return {
    select(_cols: string) {
      return {
        eq(col: string, val: unknown) {
          return {
            maybeSingle() {
              const row = itemsExisting.find((r) => r[col] === val) || null;
              return Promise.resolve({ data: row, error: null });
            },
          };
        },
      };
    },
    insert(row: Row) {
      calls.inserts.push({ table: 'line_hours_items', row });
      itemsExisting.push(row);
      return Promise.resolve({ data: null, error: null });
    },
  };
}

vi.mock('../lib/supabase', () => ({
  getSupabase: () => ({
    from: (name: string) => {
      if (name === 'line_hours_archive') return makeArchiveTable();
      if (name === 'line_hours_items') return makeItemsTable();
      throw new Error(`unexpected table: ${name}`);
    },
  }),
}));

import { listLineHoursArchive, restoreLineHoursArchive } from '../lib/db';

beforeEach(() => {
  calls.inserts = [];
  calls.updates = [];
  calls.selects = [];
  archiveRows = [];
  itemsExisting = [];
  archiveSelectError = null;
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-21T12:00:00.000Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('listLineHoursArchive', () => {
  it('maps archive rows newest-first (as returned) into the camelCase app shape', async () => {
    archiveRows = [
      {
        archive_id: 2,
        item_id: 'it-2',
        name: 'Pearl',
        type: 'PO',
        date: null,
        l1: 3,
        l2: 0,
        l3: 0,
        l4: 0,
        done_l1: true,
        done_l2: false,
        done_l3: false,
        done_l4: false,
        priority: false,
        note: 'Illy 923',
        po_status: null,
        row_json: { id: 'it-2', name: 'Pearl' },
        pos: ['923'],
        cleared_at: '2026-12-20T00:00:00.000Z',
        cleared_by: 'Jared',
        restored_at: null,
      },
    ];
    const result = await listLineHoursArchive();
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      archiveId: 2,
      itemId: 'it-2',
      name: 'Pearl',
      pos: ['923'],
      clearedBy: 'Jared',
      restoredAt: null,
    });
  });

  it('treats a missing table (migration 13 not applied) as empty, not an error', async () => {
    archiveSelectError = { code: '42P01', message: 'relation "line_hours_archive" does not exist' };
    const result = await listLineHoursArchive();
    expect(result).toEqual([]);
  });

  it('never writes anything', async () => {
    archiveRows = [];
    await listLineHoursArchive();
    expect(calls.inserts).toHaveLength(0);
    expect(calls.updates).toHaveLength(0);
  });
});

describe('restoreLineHoursArchive', () => {
  function seedArchiveRow(over: Partial<Row> = {}) {
    archiveRows.push({
      archive_id: 7,
      item_id: 'it-7',
      name: 'Patrick',
      row_json: { id: 'it-7', name: 'Patrick', type: 'PO', l1: 2, note: 'back from archive' },
      restored_at: null,
      ...over,
    });
  }

  it('id-free case: reinserts under the original id, and marks the archive row restored', async () => {
    seedArchiveRow();
    const result = await restoreLineHoursArchive(7);

    expect(calls.inserts).toHaveLength(1);
    const insertedRow = calls.inserts[0].row;
    expect(insertedRow.id).toBe('it-7');
    expect(insertedRow.name).toBe('Patrick');
    expect(insertedRow.updated_at).toBe('2026-12-21T12:00:00.000Z');
    expect(Object.keys(insertedRow).sort()).toEqual(['id', 'l1', 'name', 'note', 'type', 'updated_at'].sort());

    expect(calls.updates).toHaveLength(1);
    expect(calls.updates[0]).toMatchObject({ table: 'line_hours_archive', eqCol: 'archive_id', eqVal: 7 });
    expect(calls.updates[0].row).toEqual({ restored_at: '2026-12-21T12:00:00.000Z' });

    expect(result.id).toBe('it-7');
  });

  it('id-taken case: a fresh id is generated when the original id already exists', async () => {
    itemsExisting.push({ id: 'it-7' });
    seedArchiveRow();

    const result = await restoreLineHoursArchive(7);

    expect(calls.inserts).toHaveLength(1);
    const insertedRow = calls.inserts[0].row;
    expect(insertedRow.id).not.toBe('it-7');
    expect(String(insertedRow.id)).toMatch(/^it-7-restored-\d+$/);
    expect(result.id).toBe(insertedRow.id);
  });

  it('throws if the archive row does not exist', async () => {
    await expect(restoreLineHoursArchive(999)).rejects.toThrow(/not found/);
    expect(calls.inserts).toHaveLength(0);
    expect(calls.updates).toHaveLength(0);
  });
});
