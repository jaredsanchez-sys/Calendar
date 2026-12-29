import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { PROTOTYPE_BODY_HTML } from '../lib/prototype-body';
import { DEFAULT_TPL_LOCATIONS } from '../lib/tplinbound';

// Coverage for the duplicate-PO flag (docs/TASK.md): a PO shouldn't be on both the ARC
// calendar and 3PL Inbound at once. Same boot-the-real-app-in-jsdom harness as
// tests/prototype-tplinbound-ui.test.ts.

const dbCalls = {
  updateTplInboundDate: vi.fn(),
  updateTplInboundType: vi.fn(),
  updateTplInboundLocation: vi.fn(),
  updateTplInboundNote: vi.fn(),
  updateTplInboundManual: vi.fn(),
  updateTplInboundReceived: vi.fn(),
  saveTplLocation: vi.fn(),
  upsertEvent: vi.fn(),
  deleteEvent: vi.fn(),
  lookupPo: vi.fn(),
  insertTplInbound: vi.fn(),
};

let lookupPoResult: ((po: string) => Promise<unknown>) | null = null;
let insertTplInboundResult: ((row: unknown) => Promise<unknown>) | null = null;

let tplResult: (() => Promise<{ items: unknown[]; locations: unknown[] }>) | null = null;

const baseDbState = {
  events: [] as unknown[],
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
  upsertEvent: (...a: unknown[]) => {
    dbCalls.upsertEvent(...a);
    return Promise.resolve();
  },
  deleteEvent: (...a: unknown[]) => {
    dbCalls.deleteEvent(...a);
    return Promise.resolve();
  },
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
    arrivalDate: '2026-12-29',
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
    sheetArrivalDate: '2026-12-29',
    sheetLocationCode: 'ABONTARIO',
    ...overrides,
  };
}

// The 3 live duplicates from docs/TASK.md (12/22 check). Factory functions, not shared constants —
// tplSetStatus/tplMoveItem mutate tpl items in place, so reusing one object across tests would let
// one test's mutation (e.g. marking a PO received) leak into a later, unrelated test.
const liveEvents = () => [
  { id: 1, type: 'inbound', date: '2026-12-29', po: "Tuffy's 945 8am" },
  { id: 2, type: 'inbound', date: '2027-01-04', po: "Tuffy's 941 8 am" },
  { id: 3, type: 'ib_tent', date: '2027-01-04', po: 'Tuffy,s 946' },
];
const liveTplItems = () => [
  rawRow({ po: '945', locationCode: 'ABONTARIO', arrivalDate: '2026-12-29' }),
  rawRow({ po: '941', locationCode: 'ABFTWORTH', arrivalDate: '2026-12-29' }),
  rawRow({ po: '946', locationCode: 'ABONTARIO', arrivalDate: '2026-12-29' }),
];

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-21T12:00:00Z'));
  Object.values(dbCalls).forEach((fn) => fn.mockClear());
  baseDbState.events = [];
  tplResult = () => Promise.resolve({ items: [], locations: DEFAULT_TPL_LOCATIONS });
  lookupPoResult = () => Promise.resolve(null);
  insertTplInboundResult = () => Promise.resolve({ status: 'ok' });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('duplicate PO flag — banner', () => {
  it('shows the banner on both the calendar and 3PL tabs with the right count and PO list', async () => {
    baseDbState.events = liveEvents();
    tplResult = () => Promise.resolve({ items: liveTplItems(), locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    const calBanner = $('#calDupBanner')!;
    expect(calBanner.style.display).not.toBe('none');
    expect(calBanner.textContent).toContain('3 POs');
    expect(calBanner.textContent).toContain('945');
    expect(calBanner.textContent).toContain('941');
    expect(calBanner.textContent).toContain('946');
    switchToTpl();
    const tplBanner = $('#tplDupBanner')!;
    expect(tplBanner.style.display).not.toBe('none');
    expect(tplBanner.textContent).toContain('3 POs');
  });

  it('is hidden on both tabs when there are no duplicates', async () => {
    baseDbState.events = [{ id: 1, type: 'inbound', date: '2026-12-29', po: 'EA 757' }];
    tplResult = () => Promise.resolve({ items: [rawRow({ po: '912' })], locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    expect($('#calDupBanner')!.style.display).toBe('none');
    switchToTpl();
    expect($('#tplDupBanner')!.style.display).toBe('none');
  });

  it('clicking a PO in the banner jumps to the 3PL tab and opens that PO\'s popup', async () => {
    baseDbState.events = liveEvents();
    tplResult = () => Promise.resolve({ items: liveTplItems(), locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    const jumpBtn = $('#calDupBanner [data-duppo-jump="945"]')!;
    expect(jumpBtn).toBeTruthy();
    click(jumpBtn);
    expect($('#panel-tpl')!.classList.contains('on')).toBe(true);
    expect($('#tplEventOverlay')!.classList.contains('on')).toBe(true);
    expect($('#tplEvDupWarning')!.textContent).toContain('945');
  });

  it('disappears live once the 3PL row is marked received, with no reload', async () => {
    baseDbState.events = [liveEvents()[0]];
    tplResult = () => Promise.resolve({ items: [liveTplItems()[0]], locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    expect($('#calDupBanner')!.style.display).not.toBe('none');
    switchToTpl();
    click($('[data-tplpo="945"]')!);
    click($('[data-tplstatus="received"]')!);
    expect($('#tplDupBanner')!.style.display).toBe('none');
    expect($('[data-tplpo="945"] .dup-po-badge')).toBeFalsy();
  });
});

describe('duplicate PO flag — ⚠ badge on both chips', () => {
  it('renders the badge on the calendar event tile and the matching 3PL chip, each with a tooltip', async () => {
    baseDbState.events = [liveEvents()[0]];
    tplResult = () => Promise.resolve({ items: [liveTplItems()[0]], locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    const calBadge = $('[data-ev="1"] .dup-po-badge')!;
    expect(calBadge).toBeTruthy();
    expect(calBadge.getAttribute('title')).toContain('945');
    expect(calBadge.getAttribute('title')).toContain('3PL Inbound');

    switchToTpl();
    const tplBadge = $('[data-tplpo="945"] .dup-po-badge')!;
    expect(tplBadge).toBeTruthy();
    expect(tplBadge.getAttribute('title')).toContain('945');
    expect(tplBadge.getAttribute('title')).toContain('ARC calendar');
  });

  it('does not badge events or chips that have no match on the other side', async () => {
    baseDbState.events = [{ id: 9, type: 'inbound', date: '2026-12-29', po: 'EA 757' }];
    tplResult = () => Promise.resolve({ items: [rawRow({ po: '912' })], locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    expect($('[data-ev="9"] .dup-po-badge')).toBeFalsy();
    switchToTpl();
    expect($('[data-tplpo="912"] .dup-po-badge')).toBeFalsy();
  });
});

describe('duplicate PO flag — 3PL popup warning line', () => {
  it('shows the warning line naming the matching calendar event date + title', async () => {
    baseDbState.events = [liveEvents()[0]];
    tplResult = () => Promise.resolve({ items: [liveTplItems()[0]], locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    click($('[data-tplpo="945"]')!);
    const warning = $('#tplEvDupWarning')!;
    expect(warning.style.display).not.toBe('none');
    expect(warning.textContent).toContain('12/29');
    expect(warning.textContent).toContain("Tuffy's 945 8am");
  });

  it('hides the warning line for a PO with no calendar duplicate', async () => {
    tplResult = () => Promise.resolve({ items: [rawRow({ po: '912' })], locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    click($('[data-tplpo="912"]')!);
    expect($('#tplEvDupWarning')!.style.display).toBe('none');
  });
});

describe('duplicate PO flag — zero writes on page load', () => {
  it('computing and rendering the flag on boot never calls any write function', async () => {
    baseDbState.events = liveEvents();
    tplResult = () => Promise.resolve({ items: liveTplItems(), locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    Object.values(dbCalls).forEach((fn) => expect(fn).not.toHaveBeenCalled());
  });
});

describe('duplicate PO flag — a hand-added row (Add event) is a plain tpl item, flags just like a feed row', () => {
  it('shows the ⚠ badge and banner once a PO matching an existing ARC event is added by hand', async () => {
    baseDbState.events = [{ id: 1, type: 'inbound', date: '2026-12-29', po: "Tuffy's 99999 8am" }];
    tplResult = () => Promise.resolve({ items: [], locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    expect($('#calDupBanner')!.style.display).toBe('none');
    switchToTpl();
    click($('#tplAddEventBtn')!);
    (($('#tplAddPo') as HTMLInputElement)).value = '99999';
    (($('#tplAddLocation') as HTMLSelectElement)).value = 'TQL';
    (($('#tplAddDate') as HTMLInputElement)).value = '2026-12-29';
    click($('#tplAddSave')!);
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect($('#tplAddOverlay')!.classList.contains('on')).toBe(false);
    expect($('[data-tplpo="99999"] .dup-po-badge')).toBeTruthy();
    expect($('#tplDupBanner')!.style.display).not.toBe('none');
    expect($('#calDupBanner')!.style.display).not.toBe('none');
  });
});
