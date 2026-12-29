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
  updateTplInboundReceived: vi.fn(),
  saveTplLocation: vi.fn(),
  lookupPo: vi.fn(),
  insertTplInbound: vi.fn(),
};

let tplResult: (() => Promise<{ items: unknown[]; locations: unknown[] }>) | null = null;
let lookupPoResult: ((po: string) => Promise<unknown>) | null = null;
let insertTplInboundResult: ((row: unknown) => Promise<unknown>) | null = null;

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
  updateTplInboundReceived: (...a: unknown[]) => {
    dbCalls.updateTplInboundReceived(...a);
    return Promise.resolve();
  },
  saveTplLocation: (...a: unknown[]) => {
    dbCalls.saveTplLocation(...a);
    return Promise.resolve();
  },
  lookupPo: (...a: [string]) => {
    dbCalls.lookupPo(...a);
    return lookupPoResult!(a[0]);
  },
  insertTplInbound: (...a: [unknown]) => {
    dbCalls.insertTplInbound(...a);
    return insertTplInboundResult!(a[0]);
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
  lookupPoResult = () => Promise.resolve(null);
  insertTplInboundResult = () => Promise.resolve({ status: 'ok' });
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
    expect(chip945.textContent).toContain('TENT');
    expect(chip946.className).toContain('tpl-confirmed');
    expect(chip946.textContent).toContain('▼ CONF');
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

  it('formats chip text as "[badge] PO# · supplier short" with no truck suffix, and never merges same-site same-day POs', async () => {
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
    expect(chip945.textContent).toContain("ONT 945 · Tuffy's");
    expect(chip946.textContent).toContain("ONT 946 · Tuffy's");
    expect(chip945.textContent).not.toContain('/');
    expect(chip946.textContent).not.toContain('/');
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

describe('3PL Inbound — event popup status control (spec §10a)', () => {
  it('shows the 3-button control with Tentative pressed for a tentative PO', async () => {
    tplResult = () => Promise.resolve({ items: [rawRow({ po: '945', type: 'tentative' })], locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    click($('[data-tplpo="945"]')!);
    expect($('#tplEventOverlay')!.classList.contains('on')).toBe(true);
    expect($('[data-tplstatus="tentative"]')!.classList.contains('on')).toBe(true);
    expect($('[data-tplstatus="confirmed"]')!.classList.contains('on')).toBe(false);
    expect($('[data-tplstatus="received"]')!.classList.contains('on')).toBe(false);
  });

  it('Tentative -> Confirmed writes only type/updatedBy/updatedAt via updateTplInboundType, never updateTplInboundReceived', async () => {
    tplResult = () => Promise.resolve({ items: [rawRow({ po: '945', type: 'tentative' })], locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    click($('[data-tplpo="945"]')!);
    click($('[data-tplstatus="confirmed"]')!);
    expect(dbCalls.updateTplInboundType).toHaveBeenCalledTimes(1);
    const args = dbCalls.updateTplInboundType.mock.calls[0];
    expect(args[0]).toBe('945');
    expect(args[1]).toBe('confirmed');
    expect(dbCalls.updateTplInboundReceived).not.toHaveBeenCalled();
    expect($('[data-tplstatus="confirmed"]')!.classList.contains('on')).toBe(true);
  });

  it('-> Received writes exactly received_manual/received_manual_at via updateTplInboundReceived, never touches type', async () => {
    tplResult = () => Promise.resolve({ items: [rawRow({ po: '945', type: 'confirmed' })], locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    click($('[data-tplpo="945"]')!);
    click($('[data-tplstatus="received"]')!);
    expect(dbCalls.updateTplInboundReceived).toHaveBeenCalledTimes(1);
    const args = dbCalls.updateTplInboundReceived.mock.calls[0];
    expect(args[0]).toBe('945');
    expect(args[1]).toBe(true);
    expect(args[5]).toBeFalsy();
    expect(dbCalls.updateTplInboundType).not.toHaveBeenCalled();
    expect($('[data-tplstatus="received"]')!.classList.contains('on')).toBe(true);
  });

  it('Received -> Tentative writes received_manual=false plus type (since it differs from the stored type)', async () => {
    tplResult = () => Promise.resolve({ items: [rawRow({ po: '945', type: 'confirmed', received: true })], locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    click($('[data-tplpo="945"]')!);
    expect($('[data-tplstatus="received"]')!.classList.contains('on')).toBe(true);
    click($('[data-tplstatus="tentative"]')!);
    expect(dbCalls.updateTplInboundReceived).toHaveBeenCalledTimes(1);
    const args = dbCalls.updateTplInboundReceived.mock.calls[0];
    expect(args[0]).toBe('945');
    expect(args[1]).toBe(false);
    expect(args[5]).toBe('tentative');
    expect(dbCalls.updateTplInboundType).not.toHaveBeenCalled();
  });

  it('clicking the already-active status is a no-op (0 writes)', async () => {
    tplResult = () => Promise.resolve({ items: [rawRow({ po: '945', type: 'tentative' })], locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    click($('[data-tplpo="945"]')!);
    click($('[data-tplstatus="tentative"]')!);
    Object.values(dbCalls).forEach((fn) => expect(fn).not.toHaveBeenCalled());
  });

  it('shows the truck position parsed from the private note', async () => {
    tplResult = () =>
      Promise.resolve({
        items: [rawRow({ po: '946', privateNote: 'NutriSource SFP stocking PO 1 of 6, Ontario, CA (truck 1 of 2). 1644 bags' })],
        locations: DEFAULT_TPL_LOCATIONS,
      });
    await boot();
    switchToTpl();
    click($('[data-tplpo="946"]')!);
    expect($('#tplEvTruck')!.textContent).toContain('Truck 1 of 2');
  });
});

function dragAndDrop(source: Element, target: Element) {
  const dragStart = new Event('dragstart', { bubbles: true, cancelable: true });
  (dragStart as unknown as { dataTransfer: unknown }).dataTransfer = { effectAllowed: '', setData() {} };
  source.dispatchEvent(dragStart);
  const drop = new Event('drop', { bubbles: true, cancelable: true });
  target.dispatchEvent(drop);
  const dragEnd = new Event('dragend', { bubbles: true, cancelable: true });
  source.dispatchEvent(dragEnd);
}

describe('3PL Inbound — drag a chip to reschedule (spec §10)', () => {
  it('month view: dropping on another day writes exactly arrival_date/updated_by/updated_at', async () => {
    tplResult = () =>
      Promise.resolve({ items: [rawRow({ po: '945', arrivalDate: '2026-12-22' })], locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    const chip = $('#tplCalMonth [data-tplpo="945"]')!;
    const targetCell = $('#tplCalMonth [data-tpldate="2026-12-23"]')!;
    dragAndDrop(chip, targetCell);
    expect(dbCalls.updateTplInboundDate).toHaveBeenCalledTimes(1);
    const [po, date, updatedBy, updatedAt] = dbCalls.updateTplInboundDate.mock.calls[0];
    expect(po).toBe('945');
    expect(date).toBe('2026-12-23');
    expect(updatedBy).toBe('Calendar'); // no editor name set → stamped 'Calendar', never null
    expect(typeof updatedAt).toBe('string');
    expect(dbCalls.updateTplInboundLocation).not.toHaveBeenCalled();
    expect(dbCalls.updateTplInboundType).not.toHaveBeenCalled();
    expect(dbCalls.updateTplInboundReceived).not.toHaveBeenCalled();
    expect($('#tplCalMonth [data-tpldate="2026-12-23"] [data-tplpo="945"]')).toBeTruthy();
  });

  it('dropping on the same day makes 0 writes', async () => {
    tplResult = () =>
      Promise.resolve({ items: [rawRow({ po: '945', arrivalDate: '2026-12-22' })], locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    const chip = $('#tplCalMonth [data-tplpo="945"]')!;
    const sameCell = $('#tplCalMonth [data-tpldate="2026-12-22"]')!;
    dragAndDrop(chip, sameCell);
    Object.values(dbCalls).forEach((fn) => expect(fn).not.toHaveBeenCalled());
  });

  it("week view: dropping on a different location's lane changes only the date, never the location", async () => {
    tplResult = () =>
      Promise.resolve({
        items: [rawRow({ po: '945', locationCode: 'ABONTARIO', arrivalDate: '2026-12-22' })],
        locations: DEFAULT_TPL_LOCATIONS,
      });
    await boot();
    switchToTpl();
    click($('[data-tplview="week"]')!);
    const chip = $('#tplCalWeek [data-tplpo="945"]')!;
    // Same date (12/23), but under the TQL lane rather than ABONTARIO's own lane.
    const tqlLaneRow = $$('#tplCalWeek .tpl-week-row')[1]; // row 0 is the day-label header; row 1 is TQL
    const targetCell = Array.from(tqlLaneRow.querySelectorAll('[data-tpldate]')).find(
      (c) => (c as HTMLElement).dataset.tpldate === '2026-12-23'
    ) as HTMLElement;
    expect(targetCell).toBeTruthy();
    dragAndDrop(chip, targetCell);
    expect(dbCalls.updateTplInboundDate).toHaveBeenCalledTimes(1);
    expect(dbCalls.updateTplInboundDate.mock.calls[0][1]).toBe('2026-12-23');
    expect(dbCalls.updateTplInboundLocation).not.toHaveBeenCalled();
    // The chip is still rendered under its original (ABONTARIO) lane, just on the new date.
    const ontLaneRow = $$('#tplCalWeek .tpl-week-row').find((r) => r.textContent?.includes('ONT'))!;
    expect(ontLaneRow.querySelector('[data-tplpo="945"]')).toBeTruthy();
  });

  it('shows a Moved toast with Undo, and Undo writes the old date back (date-only)', async () => {
    tplResult = () =>
      Promise.resolve({ items: [rawRow({ po: '945', arrivalDate: '2026-12-22' })], locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    const chip = $('#tplCalMonth [data-tplpo="945"]')!;
    const targetCell = $('#tplCalMonth [data-tpldate="2026-12-23"]')!;
    dragAndDrop(chip, targetCell);
    expect($('#dbToast')!.style.display).not.toBe('none');
    expect($('#dbToast')!.textContent).toContain('Moved PO 945 to Wed 12/23');
    expect($('#dbToast')!.textContent).toContain('Undo');
    const undoBtn = $('#dbToast button')!;
    click(undoBtn);
    expect(dbCalls.updateTplInboundDate).toHaveBeenCalledTimes(2);
    const [po, date] = dbCalls.updateTplInboundDate.mock.calls[1];
    expect(po).toBe('945');
    expect(date).toBe('2026-12-22');
    expect($('#tplCalMonth [data-tpldate="2026-12-22"] [data-tplpo="945"]')).toBeTruthy();
  });

  it('dragging a chip does not also open the popup', async () => {
    tplResult = () =>
      Promise.resolve({ items: [rawRow({ po: '945', arrivalDate: '2026-12-22' })], locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    const chip = $('#tplCalMonth [data-tplpo="945"]')!;
    const targetCell = $('#tplCalMonth [data-tpldate="2026-12-23"]')!;
    dragAndDrop(chip, targetCell);
    expect($('#tplEventOverlay')!.classList.contains('on')).toBe(false);
  });
});

describe('3PL Inbound — event popup edits', () => {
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

describe('3PL Inbound — Add event: ways in', () => {
  it('the toolbar button opens the popup prefilled with today', async () => {
    await boot();
    switchToTpl();
    expect($('#tplAddOverlay')!.classList.contains('on')).toBe(false);
    click($('#tplAddEventBtn')!);
    expect($('#tplAddOverlay')!.classList.contains('on')).toBe(true);
    expect(($('#tplAddDate') as HTMLInputElement).value).toBe('2026-12-21');
    expect(($('#tplAddPo') as HTMLInputElement).value).toBe('');
    expect($('#tplAddStatusControl [data-tplstatus="tentative"]')!.classList.contains('on')).toBe(true);
  });

  it('clicking an empty month day-cell opens the popup prefilled with that date, but clicking a chip still opens the edit popup', async () => {
    tplResult = () =>
      Promise.resolve({ items: [rawRow({ po: '945', arrivalDate: '2026-12-22' })], locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    const chip = $('#tplCalMonth [data-tplpo="945"]')!;
    click(chip);
    expect($('#tplEventOverlay')!.classList.contains('on')).toBe(true);
    expect($('#tplAddOverlay')!.classList.contains('on')).toBe(false);
    click($('#tplEvCancel')!);

    const emptyCell = $('#tplCalMonth [data-tpldate="2026-12-25"]')!;
    click(emptyCell);
    expect($('#tplAddOverlay')!.classList.contains('on')).toBe(true);
    expect(($('#tplAddDate') as HTMLInputElement).value).toBe('2026-12-25');
    expect($('#tplEventOverlay')!.classList.contains('on')).toBe(false);
  });

  it('clicking an empty week location-lane cell prefills both date and that lane\'s location', async () => {
    await boot();
    switchToTpl();
    click($('[data-tplview="week"]')!);
    const ftwLaneRow = $$('#tplCalWeek .tpl-week-row').find((r) => r.textContent?.includes('FTW'))!;
    expect(ftwLaneRow).toBeTruthy();
    const cell = Array.from(ftwLaneRow.querySelectorAll('[data-tpldate]')).find(
      (c) => (c as HTMLElement).dataset.tpldate === '2026-12-23'
    ) as HTMLElement;
    expect(cell).toBeTruthy();
    click(cell);
    expect($('#tplAddOverlay')!.classList.contains('on')).toBe(true);
    expect(($('#tplAddDate') as HTMLInputElement).value).toBe('2026-12-23');
    expect(($('#tplAddLocation') as HTMLSelectElement).value).toBe('ABFTWORTH');
  });
});

describe('3PL Inbound — Add event: PO info panel', () => {
  it('typing a PO already loaded on this tab shows "already on <day> at <location>", disables Save, and Open it jumps to the edit popup', async () => {
    tplResult = () =>
      Promise.resolve({
        items: [rawRow({ po: '945', locationCode: 'ABONTARIO', arrivalDate: '2026-12-22' })],
        locations: DEFAULT_TPL_LOCATIONS,
      });
    await boot();
    switchToTpl();
    click($('#tplAddEventBtn')!);
    const poInput = $('#tplAddPo') as HTMLInputElement;
    poInput.value = '945';
    poInput.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(300);
    const panelText = $('#tplAddPoInfo')!.textContent || '';
    expect(panelText).toContain('945');
    expect(panelText).toContain('Tue 12/22');
    expect(panelText).toContain('AB Ontario, CA');
    expect(($('#tplAddSave') as HTMLButtonElement).disabled).toBe(true);
    expect(dbCalls.lookupPo).not.toHaveBeenCalled();

    click($('#tplAddOpenExisting')!);
    expect($('#tplAddOverlay')!.classList.contains('on')).toBe(false);
    expect($('#tplEventOverlay')!.classList.contains('on')).toBe(true);
  });

  it('typing a PO found via lookupPo shows supplier/cases/lines/received/note', async () => {
    lookupPoResult = () =>
      Promise.resolve({
        po: '99999',
        supplier: 'Acme Co',
        cases: 42,
        lineCount: 3,
        privateNote: 'Dock 7, call ahead',
        arrivalDate: null,
        received: false,
        updatedAt: null,
      });
    await boot();
    switchToTpl();
    click($('#tplAddEventBtn')!);
    const poInput = $('#tplAddPo') as HTMLInputElement;
    poInput.value = '99999';
    poInput.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(300);
    expect(dbCalls.lookupPo).toHaveBeenCalledWith('99999');
    const panelText = $('#tplAddPoInfo')!.textContent || '';
    expect(panelText).toContain('Acme Co');
    expect(panelText).toContain('42');
    expect(panelText).toContain('3');
    expect(panelText).toContain('Dock 7, call ahead');
    expect(($('#tplAddSave') as HTMLButtonElement).disabled).toBe(false);
  });

  it('typing a PO with no lookup match (or no po_lookup table) shows the 5-min fallback and never blocks Save', async () => {
    lookupPoResult = () => Promise.resolve(null);
    await boot();
    switchToTpl();
    click($('#tplAddEventBtn')!);
    const poInput = $('#tplAddPo') as HTMLInputElement;
    poInput.value = '77777';
    poInput.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(300);
    expect($('#tplAddPoInfo')!.textContent || '').toContain('fills in within 5 min');
    expect(($('#tplAddSave') as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('3PL Inbound — Add event: save', () => {
  it('a successful Save calls insertTplInbound with exactly the expected shape, renders the chip immediately, and closes the popup', async () => {
    await boot();
    switchToTpl();
    click($('#tplAddEventBtn')!);
    (($('#tplAddPo') as HTMLInputElement)).value = '99999';
    (($('#tplAddLocation') as HTMLSelectElement)).value = 'TQL';
    (($('#tplAddDate') as HTMLInputElement)).value = '2026-12-29';
    click($('#tplAddSave')!);
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(dbCalls.insertTplInbound).toHaveBeenCalledTimes(1);
    const payload = dbCalls.insertTplInbound.mock.calls[0][0];
    expect(payload).toEqual({
      po: '99999',
      locationCode: 'TQL',
      arrivalDate: '2026-12-29',
      type: 'tentative',
      note: null,
      updatedBy: 'Calendar',
      updatedAt: expect.any(String),
      manual: undefined,
    });
    expect($('#tplAddOverlay')!.classList.contains('on')).toBe(false);
    expect($('[data-tplpo="99999"]')).toBeTruthy();
  });

  it('opening the popup and typing a PO makes zero write calls — lookupPo is a read, the only write is Save', async () => {
    await boot();
    switchToTpl();
    click($('#tplAddEventBtn')!);
    const poInput = $('#tplAddPo') as HTMLInputElement;
    poInput.value = '88888';
    poInput.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(300);
    expect(dbCalls.lookupPo).toHaveBeenCalledWith('88888');
    const { lookupPo, ...writeCalls } = dbCalls;
    Object.values(writeCalls).forEach((fn) => expect(fn).not.toHaveBeenCalled());
  });
});
