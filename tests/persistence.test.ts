import { describe, it, expect, beforeEach, vi } from 'vitest';
import { PROTOTYPE_BODY_HTML } from '../lib/prototype-body';

// Regression tests for the 2026-11-24 data-loss report:
//  1. a failed initial load used to show the hardcoded demo data (looked like an "old snapshot");
//  2. Import / Auto-restore only called flushSaves(), so nothing was ever written to the DB;
//  3. fire-and-forget surgical writes failed silently.

let loadImpl: () => Promise<unknown>;
let ready = false;
const resetAll = vi.fn((_s?: unknown) => Promise.resolve());
const flushSaves = vi.fn(() => Promise.resolve());
const upsertEvent = vi.fn((_e?: unknown) => Promise.resolve());

vi.mock('../lib/db', () => ({
  loadAll: async () => {
    const r = await loadImpl();
    ready = true;
    return r;
  },
  upsertEvent: (e: unknown) => upsertEvent(e),
  deleteEvent: () => Promise.resolve(),
  setShowHoursTracker: () => Promise.resolve(),
  upsertEvents: () => Promise.resolve(),
  upsertManualInbound: () => Promise.resolve(),
  deleteManualInbound: () => Promise.resolve(),
  setManualInboundOrder: () => Promise.resolve(),
  upsertPostedRow: () => Promise.resolve(),
  deletePostedRow: () => Promise.resolve(),
  deletePostedRowsByArc: () => Promise.resolve(),
  setPostedRowOrder: () => Promise.resolve(),
  renamePostedArc: () => Promise.resolve(),
  setArcPalletsCount: () => Promise.resolve(),
  deleteArcPalletsByKey: () => Promise.resolve(),
  addCompleted: () => Promise.resolve(1),
  updateCompletedShipped: () => Promise.resolve(),
  deleteCompleted: () => Promise.resolve(),
  renameCompletedArc: () => Promise.resolve(),
  setAppStateFields: () => Promise.resolve(),
  getShowHoursTracker: () => Promise.resolve(false),
  saveAll: () => Promise.resolve(),
  flushSaves: () => flushSaves(),
  resetAll: (s: unknown) => resetAll(s),
  listSnapshots: () => Promise.resolve([]),
  getSnapshot: () => Promise.resolve(null),
  restoreFromSnapshot: () => Promise.resolve(),
  subscribeToChanges: () => () => {},
  isSyncBusy: () => false,
  isReadyToWrite: () => ready,
  markLoadSucceeded: () => {},
  getSessionId: () => 'test-session',
}));

function state(over: Record<string, unknown> = {}) {
  return {
    events: [{ id: 42, type: 'inbound', ship: 'RealShip', po: 'PO 1', date: '2026-11-16' }],
    manualInbound: [],
    posted: { 1: [], 2: [], 3: [] },
    completed: [],
    arcPallets: {},
    queueCount: 0,
    queueUpdated: null,
    dockPallets: 0,
    dockUpdated: null,
    showHoursTracker: false,
    dataUpdatedAt: '2026-11-15T00:00:00.000Z',
    ...over,
  };
}

async function boot() {
  document.body.innerHTML = PROTOTYPE_BODY_HTML;
  vi.resetModules();
  const { initApp } = await import('../lib/prototype');
  initApp();
  for (let i = 0; i < 20; i++) await Promise.resolve();
}
const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };

beforeEach(() => {
  ready = false;
  resetAll.mockClear();
  flushSaves.mockClear();
  upsertEvent.mockClear();
  window.alert = vi.fn();
  window.confirm = vi.fn(() => true);
});

describe('failed initial load', () => {
  it('blocks the page and never shows the demo seed data', async () => {
    loadImpl = () => Promise.reject(new Error('PGRST002 schema cache'));
    await boot();
    expect($('#dbLoadBlock')).not.toBeNull();
    expect(document.body.textContent).not.toContain('Cyclops'); // first seed event
    expect(upsertEvent).not.toHaveBeenCalled(); // no bid marker derived from bad data
  });

  it('import is refused while the DB is unreachable', async () => {
    loadImpl = () => Promise.reject(new Error('down'));
    await boot();
    ($('#importBtn') as HTMLElement).click();
    expect(window.alert).toHaveBeenCalled();
    expect(resetAll).not.toHaveBeenCalled();
  });
});

describe('import', () => {
  it('writes the imported file to the database (resetAll), not just flushSaves', async () => {
    loadImpl = () => Promise.resolve(state());
    await boot();
    const file = {
      events: [{ id: 7, type: 'inbound', ship: 'Imported', po: 'PO 9', date: '2026-11-17' }],
      manualInbound: [],
      posted: { 1: [{ id: 'p1', ship: 'S', arc: 'A', hrs: 1 }], 2: [], 3: [] },
      completed: [],
      arcPallets: { 'S|A': 3 },
    };
    const input = $('#importFile') as HTMLInputElement;
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: [new File([JSON.stringify(file)], 'b.json', { type: 'application/json' })],
    });
    input.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(resetAll).toHaveBeenCalledTimes(1));
    const saved = resetAll.mock.calls[0][0] as { events: Array<{ ship: string }>; arcPallets: Record<string, number> };
    expect(saved.events.some((e) => e.ship === 'Imported')).toBe(true);
    expect(saved.arcPallets).toEqual({ 'S|A': 3 });
    await flush();
    expect(window.alert).toHaveBeenCalledWith(expect.stringContaining('saved to the database'));
  });

  it('tells the user when the import did NOT save', async () => {
    loadImpl = () => Promise.resolve(state());
    await boot();
    resetAll.mockImplementationOnce(() => Promise.reject(new Error('insert failed')));
    const input = $('#importFile') as HTMLInputElement;
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: [new File([JSON.stringify({ events: [], posted: { 1: [{ id: 'x', ship: 'S', arc: 'A', hrs: 1 }], 2: [], 3: [] } })], 'b.json')],
    });
    input.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(window.alert).toHaveBeenCalledWith(expect.stringContaining('did NOT save')));
  });
});

describe('surgical write failure', () => {
  it('shows a persistent banner', async () => {
    loadImpl = () => Promise.resolve(state());
    await boot();
    window.dispatchEvent(new CustomEvent('arc-ops-save-failed', { detail: new Error('PGRST002') }));
    expect($('#dbSaveFailed')!.textContent).toContain('did NOT save');
  });
});
