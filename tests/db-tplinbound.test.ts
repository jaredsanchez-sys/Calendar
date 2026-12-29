import { describe, it, expect, beforeEach, vi } from 'vitest';

// Every 3PL Inbound edit must be a targeted `.update({changed fields}).eq('po', po)` (or
// `.eq('code', code)` for the legend) — never a full-row upsert. These tests pin the exact
// payload keys for each edit path, and that a missing table / empty result is treated as an
// empty state rather than an error.

type Row = Record<string, unknown>;
const updateCalls: Array<{ table: string; row: Row; eqCol: string; eqVal: unknown; selected: boolean }> = [];
const insertCalls: Array<{ table: string; row: Row }> = [];
let rejectError: unknown = null;
let itemsTableError: unknown = null;
let locationsTableError: unknown = null;
let items: Row[] = [];
let locations: Row[] = [];
let poLookupError: unknown = null;
let poLookupRow: Row | null = null;
let insertError: unknown = null;

function makeTable(name: string) {
  const q: Record<string, any> = {
    update(row: Row) {
      const call = { table: name, row, eqCol: '', eqVal: undefined as unknown, selected: false };
      updateCalls.push(call);
      const chain = {
        eq(col: string, val: unknown) {
          call.eqCol = col;
          call.eqVal = val;
          return {
            ...chain,
            select(_cols?: string) {
              call.selected = true;
              const error = name === 'tpl_locations' ? rejectError : rejectError;
              const data = error ? null : locations.filter((l) => l.code === val);
              return Promise.resolve({ data, error });
            },
            then(onOk: (v: unknown) => unknown, onErr?: (e: unknown) => unknown) {
              return Promise.resolve({ data: null, error: rejectError }).then(onOk, onErr);
            },
          };
        },
      };
      return chain;
    },
    insert(row: Row) {
      insertCalls.push({ table: name, row });
      const error = name === 'tpl_inbound' ? insertError : rejectError;
      return Promise.resolve({ data: null, error });
    },
    select() {
      if (name === 'po_lookup') {
        return {
          eq(_col: string, _val: unknown) {
            return {
              maybeSingle() {
                return Promise.resolve({ data: poLookupError ? null : poLookupRow, error: poLookupError });
              },
            };
          },
        };
      }
      return q;
    },
    order() {
      return q;
    },
    then(onOk: (v: unknown) => unknown, onErr?: (e: unknown) => unknown) {
      const error = name === 'tpl_inbound' ? itemsTableError : name === 'tpl_locations' ? locationsTableError : null;
      const data = name === 'tpl_inbound' ? items : name === 'tpl_locations' ? locations : [];
      return Promise.resolve({ data: error ? null : data, error }).then(onOk, onErr);
    },
  };
  return q;
}

vi.mock('../lib/supabase', () => ({
  getSupabase: () => ({
    from: (name: string) => makeTable(name),
  }),
}));

import {
  loadTplInboundData,
  updateTplInboundDate,
  updateTplInboundType,
  updateTplInboundLocation,
  updateTplInboundNote,
  updateTplInboundManual,
  updateTplInboundReceived,
  saveTplLocation,
  lookupPo,
  insertTplInbound,
} from '../lib/db';

beforeEach(() => {
  updateCalls.length = 0;
  insertCalls.length = 0;
  rejectError = null;
  itemsTableError = null;
  locationsTableError = null;
  items = [];
  locations = [];
  poLookupError = null;
  poLookupRow = null;
  insertError = null;
});

describe('updateTplInboundDate', () => {
  it('writes exactly arrival_date/updated_by/updated_at, filtered by po', async () => {
    await updateTplInboundDate('945', '2026-12-30', 'Jared', '2026-12-21T12:00:00.000Z');
    expect(updateCalls).toHaveLength(1);
    const call = updateCalls[0];
    expect(call.table).toBe('tpl_inbound');
    expect(Object.keys(call.row).sort()).toEqual(['arrival_date', 'updated_at', 'updated_by']);
    expect(call.row).toEqual({ arrival_date: '2026-12-30', updated_by: 'Jared', updated_at: '2026-12-21T12:00:00.000Z' });
    expect(call.eqCol).toBe('po');
    expect(call.eqVal).toBe('945');
  });
});

describe('updateTplInboundType — the Mark Confirmed / Mark Tentative toggle', () => {
  it('writes exactly type/updated_by/updated_at', async () => {
    await updateTplInboundType('945', 'confirmed', 'Jared', '2026-12-21T12:00:00.000Z');
    const call = updateCalls[0];
    expect(Object.keys(call.row).sort()).toEqual(['type', 'updated_at', 'updated_by']);
    expect(call.row.type).toBe('confirmed');
  });

  it('never writes any other field when flipping back to tentative', async () => {
    await updateTplInboundType('945', 'tentative', 'Jared', '2026-12-21T12:00:00.000Z');
    const call = updateCalls[0];
    expect(call.row).toEqual({ type: 'tentative', updated_by: 'Jared', updated_at: '2026-12-21T12:00:00.000Z' });
  });
});

describe('updateTplInboundLocation — manual override', () => {
  it('writes exactly location_code/updated_by/updated_at', async () => {
    await updateTplInboundLocation('945', 'ABFTWORTH', 'Jared', '2026-12-21T12:00:00.000Z');
    const call = updateCalls[0];
    expect(Object.keys(call.row).sort()).toEqual(['location_code', 'updated_at', 'updated_by']);
    expect(call.row.location_code).toBe('ABFTWORTH');
  });
});

describe('updateTplInboundNote', () => {
  it('writes exactly note/updated_by/updated_at', async () => {
    await updateTplInboundNote('945', 'called supplier, confirmed pickup Tue', 'Jared', '2026-12-21T12:00:00.000Z');
    const call = updateCalls[0];
    expect(Object.keys(call.row).sort()).toEqual(['note', 'updated_at', 'updated_by']);
  });
});

describe('updateTplInboundManual — pickup ref / pallets / weight / pallet dims, filled by hand', () => {
  it('writes only the field(s) actually passed', async () => {
    await updateTplInboundManual('945', { pickupRef: 'PU-10293' }, 'Jared', '2026-12-21T12:00:00.000Z');
    expect(Object.keys(updateCalls[0].row).sort()).toEqual(['pickup_ref', 'updated_at', 'updated_by']);
    expect(updateCalls[0].row.pickup_ref).toBe('PU-10293');
  });

  it('writes several at once when several are passed, and nothing else', async () => {
    await updateTplInboundManual(
      '945',
      { pallets: 2, weightLb: 1800, palletDims: '48x40x48' },
      'Jared',
      '2026-12-21T12:00:00.000Z'
    );
    const row = updateCalls[0].row;
    expect(Object.keys(row).sort()).toEqual(['pallet_dims', 'pallets', 'updated_at', 'updated_by', 'weight_lb']);
    expect(row).toMatchObject({ pallets: 2, weight_lb: 1800, pallet_dims: '48x40x48' });
  });
});

describe('updateTplInboundReceived — the status-control Received transition (spec §10a)', () => {
  it('marking Received writes exactly received_manual/received_manual_at/updated_by/updated_at, never type', async () => {
    await updateTplInboundReceived('945', true, '2026-12-21T12:00:00.000Z', 'Jared', '2026-12-21T12:00:00.000Z');
    expect(updateCalls).toHaveLength(1);
    const call = updateCalls[0];
    expect(call.table).toBe('tpl_inbound');
    expect(Object.keys(call.row).sort()).toEqual(['received_manual', 'received_manual_at', 'updated_at', 'updated_by']);
    expect(call.row).toEqual({
      received_manual: true,
      received_manual_at: '2026-12-21T12:00:00.000Z',
      updated_by: 'Jared',
      updated_at: '2026-12-21T12:00:00.000Z',
    });
    expect(call.eqCol).toBe('po');
    expect(call.eqVal).toBe('945');
  });

  it('moving off Received without a type change writes received_manual=false and no type key', async () => {
    await updateTplInboundReceived('945', false, '2026-12-21T12:00:00.000Z', 'Jared', '2026-12-21T12:00:00.000Z');
    const call = updateCalls[0];
    expect(Object.keys(call.row).sort()).toEqual(['received_manual', 'received_manual_at', 'updated_at', 'updated_by']);
    expect(call.row.received_manual).toBe(false);
  });

  it('moving off Received into a specific type also writes that type', async () => {
    await updateTplInboundReceived('945', false, '2026-12-21T12:00:00.000Z', 'Jared', '2026-12-21T12:00:00.000Z', 'confirmed');
    const call = updateCalls[0];
    expect(Object.keys(call.row).sort()).toEqual(['received_manual', 'received_manual_at', 'type', 'updated_at', 'updated_by']);
    expect(call.row.type).toBe('confirmed');
  });
});

describe('saveTplLocation — legend edit saves only that row', () => {
  it('updates name/color for an existing code', async () => {
    locations = [{ code: 'TQL', name: 'TQL Cross-Dock', color: '#2a9d8f' }];
    await saveTplLocation('TQL', { color: '#123456' });
    expect(updateCalls).toHaveLength(1);
    expect(updateCalls[0].table).toBe('tpl_locations');
    expect(updateCalls[0].row).toEqual({ color: '#123456' });
    expect(updateCalls[0].eqCol).toBe('code');
    expect(updateCalls[0].eqVal).toBe('TQL');
    expect(insertCalls).toHaveLength(0);
  });

  it('inserts a new row when the code has no legend entry yet (a new 3PL the feed surfaced)', async () => {
    locations = [];
    await saveTplLocation('NEWCODE', { name: 'New Site', color: '#654321' });
    expect(insertCalls).toHaveLength(1);
    expect(insertCalls[0].table).toBe('tpl_locations');
    expect(insertCalls[0].row).toMatchObject({ code: 'NEWCODE', name: 'New Site', color: '#654321' });
  });
});

describe('loadTplInboundData — missing table or empty result is an empty state, not an error', () => {
  it('returns empty arrays when both tables are missing (migration not run yet)', async () => {
    itemsTableError = { code: '42P01', message: 'relation "tpl_inbound" does not exist' };
    locationsTableError = { code: '42P01', message: 'relation "tpl_locations" does not exist' };
    const result = await loadTplInboundData();
    expect(result).toEqual({ items: [], locations: [] });
  });

  it('returns empty arrays when the tables exist but have no rows', async () => {
    items = [];
    locations = [];
    const result = await loadTplInboundData();
    expect(result).toEqual({ items: [], locations: [] });
  });

  it('maps real rows, including the sheet_* hold shadow columns', async () => {
    items = [
      {
        po: '945',
        supplier: 'NutriSource',
        location_code: 'ABONTARIO',
        arrival_date: '2026-12-29',
        type: 'tentative',
        cases: 10,
        pallets: null,
        weight_lb: null,
        line_count: 2,
        note: null,
        private_note: 'Ontario, CA',
        received: false,
        received_date: null,
        pickup_ref: null,
        pallet_dims: null,
        updated_by: null,
        updated_at: '2026-12-21T00:00:00.000Z',
        sheet_arrival_date: '2026-12-29',
        sheet_location_code: 'ABONTARIO',
      },
    ];
    locations = [{ code: 'ABONTARIO', name: 'AB Ontario, CA', color: '#3b82f6', badge: 'ONT', address: '', sort_order: 1 }];
    const result = await loadTplInboundData();
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({ po: '945', locationCode: 'ABONTARIO', sheetArrivalDate: '2026-12-29' });
    expect(result.locations[0]).toEqual({ code: 'ABONTARIO', name: 'AB Ontario, CA', color: '#3b82f6', badge: 'ONT', address: '', sortOrder: 1 });
  });

  it('maps received_manual/received_manual_at when present', async () => {
    items = [{
      po: '945', supplier: 'NutriSource', location_code: 'ABONTARIO', arrival_date: '2026-12-29',
      type: 'tentative', cases: 10, pallets: null, weight_lb: null, line_count: 2, note: null,
      private_note: 'Ontario, CA', received: false, received_date: null, pickup_ref: null,
      pallet_dims: null, updated_by: null, updated_at: '2026-12-21T00:00:00.000Z',
      sheet_arrival_date: '2026-12-29', sheet_location_code: 'ABONTARIO',
      received_manual: true, received_manual_at: '2026-12-22T00:00:00.000Z',
    }];
    const result = await loadTplInboundData();
    expect(result.items[0]).toMatchObject({ receivedManual: true, receivedManualAt: '2026-12-22T00:00:00.000Z' });
  });

  it('tolerates received_manual/received_manual_at missing (migration 14 not yet run) as null, without erroring', async () => {
    items = [{
      po: '945', supplier: 'NutriSource', location_code: 'ABONTARIO', arrival_date: '2026-12-29',
      type: 'tentative', cases: 10, pallets: null, weight_lb: null, line_count: 2, note: null,
      private_note: 'Ontario, CA', received: false, received_date: null, pickup_ref: null,
      pallet_dims: null, updated_by: null, updated_at: '2026-12-21T00:00:00.000Z',
      sheet_arrival_date: '2026-12-29', sheet_location_code: 'ABONTARIO',
    }];
    const result = await loadTplInboundData();
    expect(result.items[0]).toMatchObject({ receivedManual: null, receivedManualAt: null });
  });

  it('propagates a real (non-missing-table) error', async () => {
    itemsTableError = { message: 'boom' };
    await expect(loadTplInboundData()).rejects.toBeTruthy();
  });
});

describe('write failure dispatches arc-ops-save-failed', () => {
  it('on a real update error', async () => {
    rejectError = { message: 'boom' };
    const handler = vi.fn();
    window.addEventListener('arc-ops-save-failed', handler);
    await expect(updateTplInboundDate('945', '2026-12-30', 'Jared', '2026-12-21T12:00:00.000Z')).rejects.toBeTruthy();
    expect(handler).toHaveBeenCalledTimes(1);
    window.removeEventListener('arc-ops-save-failed', handler);
  });
});

describe('lookupPo — read-only PO-info lookup (supabase/15_po_lookup.sql)', () => {
  it('maps a found row', async () => {
    poLookupRow = {
      po: '950', supplier: 'Tuffy\'s', cases: 12, line_count: 3, private_note: 'Ontario, CA',
      arrival_date: '2026-12-29', received: false, updated_at: '2026-12-21T00:00:00.000Z',
    };
    const info = await lookupPo('950');
    expect(info).toEqual({
      po: '950', supplier: 'Tuffy\'s', cases: 12, lineCount: 3, privateNote: 'Ontario, CA',
      arrivalDate: '2026-12-29', received: false, updatedAt: '2026-12-21T00:00:00.000Z',
    });
  });

  it('returns null when the PO has no row yet', async () => {
    poLookupRow = null;
    expect(await lookupPo('999999')).toBeNull();
  });

  it('returns null, never throws, when the table is missing', async () => {
    poLookupError = { code: '42P01', message: 'relation "po_lookup" does not exist' };
    await expect(lookupPo('950')).resolves.toBeNull();
  });

  it('returns null, never throws, on any other error', async () => {
    poLookupError = { message: 'boom' };
    await expect(lookupPo('950')).resolves.toBeNull();
  });
});

describe('insertTplInbound — the add-popup Save (plain insert, never upsert)', () => {
  it('writes exactly po/location_code/arrival_date/type/note/updated_by/updated_at with no optional fields', async () => {
    const result = await insertTplInbound({
      po: '99999', locationCode: 'TQL', arrivalDate: '2026-12-30', type: 'tentative',
      updatedBy: 'Jared', updatedAt: '2026-12-21T12:00:00.000Z',
    });
    expect(result).toEqual({ status: 'ok' });
    expect(insertCalls).toHaveLength(1);
    expect(insertCalls[0].table).toBe('tpl_inbound');
    expect(Object.keys(insertCalls[0].row).sort()).toEqual(
      ['arrival_date', 'location_code', 'note', 'po', 'type', 'updated_at', 'updated_by'].sort()
    );
    expect(insertCalls[0].row).toEqual({
      po: '99999', location_code: 'TQL', arrival_date: '2026-12-30', type: 'tentative', note: null,
      updated_by: 'Jared', updated_at: '2026-12-21T12:00:00.000Z',
    });
  });

  it('never sends sheet_arrival_date/sheet_location_code/received/received_manual', async () => {
    await insertTplInbound({
      po: '99999', locationCode: 'TQL', arrivalDate: '2026-12-30', type: 'confirmed', note: 'called ahead',
      updatedBy: 'Jared', updatedAt: '2026-12-21T12:00:00.000Z',
    });
    const keys = Object.keys(insertCalls[0].row);
    for (const forbidden of ['sheet_arrival_date', 'sheet_location_code', 'received', 'received_manual', 'received_manual_at']) {
      expect(keys).not.toContain(forbidden);
    }
  });

  it('adds only the manual fields actually filled in', async () => {
    await insertTplInbound({
      po: '99999', locationCode: 'TQL', arrivalDate: '2026-12-30', type: 'tentative',
      updatedBy: 'Jared', updatedAt: '2026-12-21T12:00:00.000Z',
      manual: { pickupRef: 'PU-1', pallets: 4 },
    });
    expect(Object.keys(insertCalls[0].row).sort()).toEqual(
      ['arrival_date', 'location_code', 'note', 'pallets', 'pickup_ref', 'po', 'type', 'updated_at', 'updated_by'].sort()
    );
    expect(insertCalls[0].row).toMatchObject({ pickup_ref: 'PU-1', pallets: 4 });
    expect(insertCalls[0].row).not.toHaveProperty('weight_lb');
    expect(insertCalls[0].row).not.toHaveProperty('pallet_dims');
  });

  it('returns a duplicate result on Postgres 23505 instead of throwing', async () => {
    insertError = { code: '23505', message: 'duplicate key value violates unique constraint' };
    const result = await insertTplInbound({
      po: '950', locationCode: 'TQL', arrivalDate: '2026-12-30', type: 'tentative',
      updatedBy: 'Jared', updatedAt: '2026-12-21T12:00:00.000Z',
    });
    expect(result).toEqual({ status: 'duplicate' });
  });

  it('throws (and dispatches arc-ops-save-failed) on any other insert error', async () => {
    insertError = { message: 'boom' };
    const handler = vi.fn();
    window.addEventListener('arc-ops-save-failed', handler);
    await expect(
      insertTplInbound({
        po: '950', locationCode: 'TQL', arrivalDate: '2026-12-30', type: 'tentative',
        updatedBy: 'Jared', updatedAt: '2026-12-21T12:00:00.000Z',
      })
    ).rejects.toBeTruthy();
    expect(handler).toHaveBeenCalledTimes(1);
    window.removeEventListener('arc-ops-save-failed', handler);
  });
});
