import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { PROTOTYPE_BODY_HTML } from '../lib/prototype-body';
import { DEFAULT_TPL_LOCATIONS, UNASSIGNED_COLOR } from '../lib/tplinbound';

// End-to-end-ish coverage for the 3PL Inbound tab, same harness style as
// tests/linehours-ui.test.ts: boots the real prototype into jsdom with ../lib/db stubbed,
// then drives it like a user would.

const dbCalls = {
  updateTplInboundDate: vi.fn(),
  updateTplInboundType: vi.fn(),
  updateTplInboundLocation: vi.fn(),
  updateTplInboundNote: vi.fn(),
  updateTplInboundManual: vi.fn(),
  saveTplLocation: vi.fn(),
};

let tplResult: (() => Promise<{ items: unknown[]; locations: unknown[] }>) | null = null;

const baseDbState = {
  events: [],
  manualInbound: [],
  posted: { 1: [], 2: [], 3: [] },
  completed: [],
  arcPallets: {},
  queueCount: 0,
  queueUpdated: null,
  dockPallets: 0,
  dockUpdated: null,
  showHoursTracker: false,
  dataUpdatedAt: '2026-12-21T00:00:00.000Z',
};

class LineHoursTablesMissingError extends Error {
  constructor() {
    super('line_hours_items / line_hours_people not found');
    this.name = 'LineHoursTablesMissingError';
  }
}

vi.mock('../lib/db', () => ({
  loadAll: () => Promise.resolve(baseDbState),
  upsertEvent: () => Promise.resolve(),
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
  flushSaves: () => Promise.resolve(),
  resetAll: () => Promise.resolve(),
  listSnapshots: () => Promise.resolve([]),
  getSnapshot: () => Promise.resolve(null),
  restoreFromSnapshot: () => Promise.resolve(),
  subscribeToChanges: () => () => {},
  isSyncBusy: () => false,
  isReadyToWrite: () => true,
  markLoadSucceeded: () => {},
  getSessionId: () => 'test-session',
  LineHoursTablesMissingError,
  loadLineHoursData: () => Promise.reject(new LineHoursTablesMissingError()),
  loadLineHoursBlackouts: () => Promise.resolve([]),
  isPoStatusColumnMissing: () => false,
  isHoldColumnsMissing: () => false,
  loadTplInboundData: () => tplResult!(),
  updateTplInboundDate: (...a: unknown[]) => {
    dbCalls.updateTplInboundDate(...a);
    return Promise.resolve();
  },
  updateTplInboundType: (...a: unknown[]) => {
    dbCalls.updateTplInboundType(...a);
    return Promise.resolve();
  },
  updateTplInboundLocation: (...a: unknown[]) => {
    dbCalls.updateTplInboundLocation(...a);
    return Promise.resolve();
  },
  updateTplInboundNote: (...a: unknown[]) => {
    dbCalls.updateTplInboundNote(...a);
    return Promise.resolve();
  },
  updateTplInboundManual: (...a: unknown[]) => {
    dbCalls.updateTplInboundManual(...a);
    return Promise.resolve();
  },
  saveTplLocation: (...a: unknown[]) => {
    dbCalls.saveTplLocation(...a);
    return Promise.resolve();
  },
}));

async function boot() {
  document.body.innerHTML = PROTOTYPE_BODY_HTML;
  vi.resetModules();
  const { initApp } = await import('../lib/prototype');
  initApp();
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const $$ = (s: string) => Array.from(document.querySelectorAll(s)) as HTMLElement[];
const click = (el: Element) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
const switchToTpl = () => click($('[data-tab="tpl"]')!);

function rawRow(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    po: '945',
    supplier: 'NutriSource SFP',
    locationCode: 'ABONTARIO',
    arrivalDate: '2026-12-22',
    type: 'tentative',
    cases: 10,
    pallets: null,
    weightLb: null,
    lineCount: 2,
    note: null,
    privateNote: 'Ontario, CA',
    received: false,
    receivedDate: null,
    pickupRef: null,
    palletDims: null,
    updatedBy: null,
    updatedAt: '2026-12-21T00:00:00.000Z',
    sheetArrivalDate: '2026-12-22',
    sheetLocationCode: 'ABONTARIO',
    ...overrides,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-21T12:00:00Z'));
  Object.values(dbCalls).forEach((fn) => fn.mockClear());
  tplResult = () => Promise.resolve({ items: [], locations: DEFAULT_TPL_LOCATIONS });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('3PL Inbound tab — presence and empty state', () => {
  it('has a tab button next to Line Hours and a panel with an empty-state toggle', async () => {
    await boot();
    expect($('[data-tab="tpl"]')).toBeTruthy();
    expect($('#panel-tpl')).toBeTruthy();
    expect($('#tplMissing')).toBeTruthy();
    expect($('#tplBody')).toBeTruthy();
  });

  it('shows the body (not the missing-table message) once the loader returns, even with zero rows', async () => {
    await boot();
    switchToTpl();
    expect($('#panel-tpl')!.classList.contains('on')).toBe(true);
    expect($('#tplMissing')!.style.display).toBe('none');
    expect($('#tplBody')!.style.display).toBe('');
    expect($('#tplEmpty')!.style.display).not.toBe('none');
  });

  it('shows the missing-table message instead of crashing when the tables are not migrated yet', async () => {
    tplResult = () => Promise.reject(new Error('relation "tpl_inbound" does not exist'));
    await boot();
    switchToTpl();
    expect($('#tplMissing')!.style.display).toBe('');
    expect($('#tplBody')!.style.display).toBe('none');
    // other tabs keep working
    expect($('#panel-cal')).toBeTruthy();
  });
});

describe('3PL Inbound — zero writes on page load', () => {
  it('never calls any tpl write function just from booting and switching to the tab', async () => {
    tplResult = () => Promise.resolve({ items: [rawRow()], locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    Object.values(dbCalls).forEach((fn) => expect(fn).not.toHaveBeenCalled());
  });
});

describe('3PL Inbound — legend', () => {
  it('renders TQL then an AB group header, with each site colored per the seed', async () => {
    await boot();
    switchToTpl();
    const legendHtml = $('#tplLegend')!.innerHTML;
    const tqlIdx = legendHtml.indexOf('TQL Cross-Dock');
    const groupIdx = legendHtml.indexOf('>AB<');
    const ontarioIdx = legendHtml.indexOf('AB Ontario, CA');
    expect(tqlIdx).toBeGreaterThanOrEqual(0);
    expect(groupIdx).toBeGreaterThan(tqlIdx);
    expect(ontarioIdx).toBeGreaterThan(groupIdx);
    const tqlBtn = $('[data-tpl-legtoggle="TQL"]')!;
    expect(tqlBtn.innerHTML).toContain('#2a9d8f');
  });

  it('clicking a legend item toggles that location off the calendar as a view filter — no write', async () => {
    tplResult = () =>
      Promise.resolve({
        items: [rawRow({ po: '945', locationCode: 'ABONTARIO', arrivalDate: '2026-12-22' })],
        locations: DEFAULT_TPL_LOCATIONS,
      });
    await boot();
    switchToTpl();
    expect($('[data-tplpo="945"]')).toBeTruthy();
    click($('[data-tpl-legtoggle="ABONTARIO"]')!);
    expect($('[data-tplpo="945"]')).toBeFalsy();
    expect($('[data-tpl-legtoggle="ABONTARIO"]')!.classList.contains('tpl-leg-hidden')).toBe(true);
    expect(dbCalls.saveTplLocation).not.toHaveBeenCalled();
    // toggling back shows it again
    click($('[data-tpl-legtoggle="ABONTARIO"]')!);
    expect($('[data-tplpo="945"]')).toBeTruthy();
  });

  it('editing a legend color saves only that one location row', async () => {
    await boot();
    switchToTpl();
    click($('[data-tpl-legedit="TQL"]')!);
    expect($('#tplLegendOverlay')!.classList.contains('on')).toBe(true);
    const colorInput = $('#tplLegColor') as HTMLInputElement;
    colorInput.value = '#123456';
    click($('#tplLegSave')!);
    expect(dbCalls.saveTplLocation).toHaveBeenCalledTimes(1);
    expect(dbCalls.saveTplLocation.mock.calls[0][0]).toBe('TQL');
    expect(dbCalls.saveTplLocation.mock.calls[0][1]).toEqual({ color: '#123456' });
  });
});

describe('3PL Inbound — event rendering', () => {
  it('renders tentative, confirmed, and received with distinct visual classes', async () => {
    tplResult = () =>
      Promise.resolve({
        items: [
          rawRow({ po: '945', type: 'tentative', received: false }),
          rawRow({ po: '946', type: 'confirmed', received: false }),
          rawRow({ po: '950', locationCode: 'TQL', type: 'confirmed', received: true }),
        ],
        locations: DEFAULT_TPL_LOCATIONS,
      });
    await boot();
    switchToTpl();
    const chip945 = $('[data-tplpo="945"]')!;
    const chip946 = $('[data-tplpo="946"]')!;
    const chip950 = $('[data-tplpo="950"]')!;
    expect(chip945.className).toContain('tpl-tentative');
    expect(chip945.textContent).toContain('▽');
    expect(chip946.className).toContain('tpl-confirmed');
    expect(chip946.textContent).toContain('▼');
    expect(chip950.className).toContain('tpl-received');
    expect(chip950.textContent).toContain('✓');
  });

  it('renders an unknown location grey with the unassigned color', async () => {
    tplResult = () =>
      Promise.resolve({
        items: [rawRow({ po: '999', locationCode: 'NEWSITE' })],
        locations: DEFAULT_TPL_LOCATIONS,
      });
    await boot();
    switchToTpl();
    const chip = $('[data-tplpo="999"]')!;
    expect(chip.getAttribute('style')).toContain(UNASSIGNED_COLOR);
  });

  it('formats chip text as "[badge] PO# · supplier short · truck x/y" and never merges same-site same-day POs', async () => {
    tplResult = () =>
      Promise.resolve({
        items: [
          rawRow({ po: '945', supplier: "Tuffy's", locationCode: 'ABONTARIO', arrivalDate: '2026-12-22' }),
          rawRow({ po: '946', supplier: "Tuffy's", locationCode: 'ABONTARIO', arrivalDate: '2026-12-22' }),
        ],
        locations: DEFAULT_TPL_LOCATIONS,
      });
    await boot();
    switchToTpl();
    const chips = $$('[data-tplpo]');
    expect(chips).toHaveLength(2);
    const chip945 = $('[data-tplpo="945"]')!;
    const chip946 = $('[data-tplpo="946"]')!;
    expect(chip945.textContent).toContain("ONT 945 · Tuffy's · 1/2");
    expect(chip946.textContent).toContain("ONT 946 · Tuffy's · 2/2");
  });

  it('stacks same-day multi-site chips in the fixed TQL,ONT,FTW,EDG,GSN,BTH order', async () => {
    tplResult = () =>
      Promise.resolve({
        items: [
          rawRow({ po: '941', locationCode: 'ABFTWORTH', arrivalDate: '2026-12-29' }),
          rawRow({ po: '950', locationCode: 'TQL', arrivalDate: '2026-12-29' }),
          rawRow({ po: '942', locationCode: 'ABGASTON', arrivalDate: '2026-12-29' }),
        ],
        locations: DEFAULT_TPL_LOCATIONS,
      });
    await boot();
    switchToTpl();
    const cell = $('[data-tpldate="2026-12-29"]')!;
    const html = cell.innerHTML;
    const tqlIdx = html.indexOf('data-tplpo="950"');
    const ftwIdx = html.indexOf('data-tplpo="941"');
    const gsnIdx = html.indexOf('data-tplpo="942"');
    expect(tqlIdx).toBeGreaterThanOrEqual(0);
    expect(ftwIdx).toBeGreaterThan(tqlIdx);
    expect(gsnIdx).toBeGreaterThan(ftwIdx);
  });
});

describe('3PL Inbound — event popup edits', () => {
  it('Mark Confirmed writes only type/updatedBy/updatedAt and flips the toggle label', async () => {
    tplResult = () => Promise.resolve({ items: [rawRow({ po: '945', type: 'tentative' })], locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    click($('[data-tplpo="945"]')!);
    expect($('#tplEventOverlay')!.classList.contains('on')).toBe(true);
    expect($('#tplEvToggleStatus')!.textContent).toBe('Mark Confirmed');
    click($('#tplEvToggleStatus')!);
    expect(dbCalls.updateTplInboundType).toHaveBeenCalledTimes(1);
    const args = dbCalls.updateTplInboundType.mock.calls[0];
    expect(args[0]).toBe('945');
    expect(args[1]).toBe('confirmed');
    expect($('#tplEvToggleStatus')!.textContent).toBe('Mark Tentative');
  });

  it('filling pickup ref / pallets by hand and saving writes only the manual fields touched', async () => {
    tplResult = () => Promise.resolve({ items: [rawRow({ po: '945' })], locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    click($('[data-tplpo="945"]')!);
    (($('#tplEvPickupRef') as HTMLInputElement)).value = 'PU-10293';
    (($('#tplEvPallets') as HTMLInputElement)).value = '2';
    click($('#tplEvSave')!);
    expect(dbCalls.updateTplInboundManual).toHaveBeenCalledTimes(1);
    const [po, fields] = dbCalls.updateTplInboundManual.mock.calls[0];
    expect(po).toBe('945');
    expect(fields).toEqual({ pickupRef: 'PU-10293', pallets: 2 });
    // untouched fields (date/location/note) triggered no other write
    expect(dbCalls.updateTplInboundDate).not.toHaveBeenCalled();
    expect(dbCalls.updateTplInboundLocation).not.toHaveBeenCalled();
    expect(dbCalls.updateTplInboundNote).not.toHaveBeenCalled();
  });

  it('Save with nothing changed writes nothing at all', async () => {
    tplResult = () => Promise.resolve({ items: [rawRow({ po: '945' })], locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    click($('[data-tplpo="945"]')!);
    click($('#tplEvSave')!);
    Object.values(dbCalls).forEach((fn) => expect(fn).not.toHaveBeenCalled());
  });
});
