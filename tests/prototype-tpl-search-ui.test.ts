import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { PROTOTYPE_BODY_HTML } from '../lib/prototype-body';
import { DEFAULT_TPL_LOCATIONS } from '../lib/tplinbound';

// Coverage for the 3PL Inbound search box (docs/TASK.md: "Search box on the 3PL Inbound tab").
// Same boot-the-real-app-in-jsdom harness as tests/prototype-tplinbound-ui.test.ts.

const dbCalls = {
  updateTplInboundDate: vi.fn(),
  updateTplInboundType: vi.fn(),
  updateTplInboundLocation: vi.fn(),
  updateTplInboundNote: vi.fn(),
  updateTplInboundManual: vi.fn(),
  updateTplInboundReceived: vi.fn(),
  saveTplLocation: vi.fn(),
};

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

function type(input: HTMLInputElement, value: string) {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function rawRow(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    po: '945',
    supplier: "Tuffy's",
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

// 941-946 across two months, matching docs/TASK.md's example rows, plus one unrelated PO.
const searchFixtureItems = () => [
  rawRow({ po: '945', supplier: "Tuffy's", locationCode: 'ABONTARIO', arrivalDate: '2026-12-29' }),
  rawRow({ po: '941', supplier: "Tuffy's", locationCode: 'ABFTWORTH', arrivalDate: '2027-01-04' }),
  rawRow({ po: '946', supplier: "Tuffy's", locationCode: 'ABONTARIO', arrivalDate: '2027-01-04' }),
  rawRow({ po: '200', supplier: 'Acme Co', locationCode: 'TQL', arrivalDate: '2026-12-22' }),
];

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-21T12:00:00Z'));
  Object.values(dbCalls).forEach((fn) => fn.mockClear());
  tplResult = () => Promise.resolve({ items: [], locations: DEFAULT_TPL_LOCATIONS });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('3PL Inbound search box — presence and look', () => {
  it('renders a search input matching #calSearch\'s placeholder convention, next to the toolbar', async () => {
    await boot();
    switchToTpl();
    const input = $('#tplSearch') as HTMLInputElement;
    expect(input).toBeTruthy();
    expect(input.placeholder).toBe('Search PO#, supplier, location…');
  });

  it('the clear (✕) button is hidden while the box is empty', async () => {
    await boot();
    switchToTpl();
    expect($('#tplSearchClear')!.style.display).toBe('none');
  });

  it('the results list is hidden while the box is empty', async () => {
    tplResult = () => Promise.resolve({ items: searchFixtureItems(), locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    expect($('#tplSearchResults')!.style.display).toBe('none');
  });
});

describe('3PL Inbound search box — filters chips as you type', () => {
  it('typing a partial PO hides non-matching chips in month view', async () => {
    tplResult = () => Promise.resolve({ items: searchFixtureItems(), locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    expect($('[data-tplpo="945"]')).toBeTruthy();
    expect($('[data-tplpo="200"]')).toBeTruthy();
    type($('#tplSearch') as HTMLInputElement, '94');
    expect($('[data-tplpo="945"]')).toBeTruthy(); // still in the current (December) month grid
    expect($('[data-tplpo="200"]')).toBeFalsy(); // PO 200 doesn't match "94"
  });

  it('clearing the box (typing empty) shows everything again', async () => {
    tplResult = () => Promise.resolve({ items: searchFixtureItems(), locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    const input = $('#tplSearch') as HTMLInputElement;
    type(input, '945');
    expect($('[data-tplpo="200"]')).toBeFalsy();
    type(input, '');
    expect($('[data-tplpo="200"]')).toBeTruthy();
  });

  it('is case-insensitive when matching supplier', async () => {
    tplResult = () => Promise.resolve({ items: searchFixtureItems(), locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    type($('#tplSearch') as HTMLInputElement, 'TUFFY');
    expect($('[data-tplpo="945"]')).toBeTruthy();
    expect($('[data-tplpo="200"]')).toBeFalsy();
  });

  it('filters chips in week view too', async () => {
    tplResult = () => Promise.resolve({ items: searchFixtureItems(), locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    click($('[data-tplview="week"]')!);
    type($('#tplSearch') as HTMLInputElement, '200');
    expect($$('#tplCalWeek [data-tplpo]')).toHaveLength(1);
    expect($('#tplCalWeek [data-tplpo="200"]')).toBeTruthy();
  });
});

describe('3PL Inbound search box — results list', () => {
  it('shows a row per match, sorted by arrival date, whenever the box has text', async () => {
    tplResult = () => Promise.resolve({ items: searchFixtureItems(), locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    type($('#tplSearch') as HTMLInputElement, '94');
    expect($('#tplSearchResults')!.style.display).not.toBe('none');
    const rows = $$('#tplSearchResults [data-tplsearch-po]');
    // 945 (12/29), 941 and 946 (both 1/4) all contain "94"; 200 does not.
    expect(rows.map((r) => r.dataset.tplsearchPo)).toEqual(['945', '941', '946']);
  });

  it('formats each row as "[status] PO # · supplier · badge · day"', async () => {
    tplResult = () => Promise.resolve({ items: [rawRow({ po: '945', supplier: "Tuffy's", locationCode: 'ABONTARIO', arrivalDate: '2026-12-29' })], locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    type($('#tplSearch') as HTMLInputElement, '945');
    const row = $('#tplSearchResults [data-tplsearch-po="945"]')!;
    expect(row.textContent).toContain('TENT');
    expect(row.textContent).toContain("PO 945 · Tuffy's · ONT · Tue 12/29");
  });

  it('caps the list at 50 rows', async () => {
    const many = Array.from({ length: 60 }, (_, i) =>
      rawRow({ po: String(100 + i), arrivalDate: `2026-12-${String((i % 27) + 1).padStart(2, '0')}` })
    );
    tplResult = () => Promise.resolve({ items: many, locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    type($('#tplSearch') as HTMLInputElement, '1');
    expect($$('#tplSearchResults [data-tplsearch-po]').length).toBe(50);
  });

  it('shows "No 3PL POs match \'...\'" when nothing matches', async () => {
    tplResult = () => Promise.resolve({ items: searchFixtureItems(), locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    type($('#tplSearch') as HTMLInputElement, 'zzz-nope');
    expect($('#tplSearchResults')!.textContent).toContain("No 3PL POs match 'zzz-nope'");
  });

  it('finds a PO that is in a different month than the one currently shown', async () => {
    tplResult = () => Promise.resolve({ items: searchFixtureItems(), locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl(); // current month is December 2026; PO 941/946 arrive in January 2027
    type($('#tplSearch') as HTMLInputElement, '941');
    const rows = $$('#tplSearchResults [data-tplsearch-po]');
    expect(rows.map((r) => r.dataset.tplsearchPo)).toEqual(['941']);
  });
});

describe('3PL Inbound search box — clicking a result', () => {
  it('jumps the month, highlights the chip, and opens its popup', async () => {
    tplResult = () => Promise.resolve({ items: searchFixtureItems(), locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    expect($('#tplPeriodLabel')!.textContent).toContain('December');
    type($('#tplSearch') as HTMLInputElement, '941');
    click($('#tplSearchResults [data-tplsearch-po="941"]')!);
    expect($('#tplPeriodLabel')!.textContent).toContain('January');
    expect($('#tplEventOverlay')!.classList.contains('on')).toBe(true);
    expect($('#tplEvTitle')!.textContent).toContain('941');
    const chip = $('[data-tplpo="941"]')!;
    expect(chip.classList.contains('tpl-chip-flash')).toBe(true);
  });

  it('makes no db write calls', async () => {
    tplResult = () => Promise.resolve({ items: searchFixtureItems(), locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    type($('#tplSearch') as HTMLInputElement, '941');
    click($('#tplSearchResults [data-tplsearch-po="941"]')!);
    Object.values(dbCalls).forEach((fn) => expect(fn).not.toHaveBeenCalled());
  });
});

describe('3PL Inbound search box — hidden locations', () => {
  it('a chip in a hidden location stays hidden on the grid even when it matches', async () => {
    tplResult = () => Promise.resolve({ items: searchFixtureItems(), locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    click($('[data-tpl-legtoggle="ABONTARIO"]')!);
    type($('#tplSearch') as HTMLInputElement, '945');
    expect($('[data-tplpo="945"]')).toBeFalsy();
  });

  it('when the only matches are in a hidden location, the results list still shows them, greyed, with "(location hidden)"', async () => {
    tplResult = () => Promise.resolve({ items: searchFixtureItems(), locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    click($('[data-tpl-legtoggle="ABONTARIO"]')!);
    type($('#tplSearch') as HTMLInputElement, '945');
    const row = $('#tplSearchResults [data-tplsearch-po="945"]')!;
    expect(row).toBeTruthy();
    expect(row.textContent).toContain('(location hidden)');
    expect(row.classList.contains('tpl-search-row-hidden')).toBe(true);
  });
});

describe('3PL Inbound search box — clear', () => {
  it('Esc clears the search box, the chips, and the results list', async () => {
    tplResult = () => Promise.resolve({ items: searchFixtureItems(), locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    const input = $('#tplSearch') as HTMLInputElement;
    type(input, '945');
    expect($('[data-tplpo="200"]')).toBeFalsy();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(input.value).toBe('');
    expect($('[data-tplpo="200"]')).toBeTruthy();
    expect($('#tplSearchResults')!.style.display).toBe('none');
  });

  it('clicking the ✕ button clears the search', async () => {
    tplResult = () => Promise.resolve({ items: searchFixtureItems(), locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    const input = $('#tplSearch') as HTMLInputElement;
    type(input, '945');
    expect($('#tplSearchClear')!.style.display).not.toBe('none');
    click($('#tplSearchClear')!);
    expect(input.value).toBe('');
    expect($('#tplSearchClear')!.style.display).toBe('none');
    expect($('[data-tplpo="200"]')).toBeTruthy();
  });
});

describe('3PL Inbound search box — zero writes', () => {
  it('typing, viewing results, and clearing never calls any tpl write function', async () => {
    tplResult = () => Promise.resolve({ items: searchFixtureItems(), locations: DEFAULT_TPL_LOCATIONS });
    await boot();
    switchToTpl();
    const input = $('#tplSearch') as HTMLInputElement;
    type(input, '945');
    type(input, '');
    Object.values(dbCalls).forEach((fn) => expect(fn).not.toHaveBeenCalled());
  });
});
