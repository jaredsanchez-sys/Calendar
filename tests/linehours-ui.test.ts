import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { PROTOTYPE_BODY_HTML } from '../lib/prototype-body';

// End-to-end-ish coverage for the Line Hours tab UI, same harness style as
// prototype-app.test.ts: boots the real prototype into jsdom with ../lib/db
// stubbed, then drives it like a user would.

class LineHoursTablesMissingError extends Error {
  constructor() {
    super('line_hours_items / line_hours_people not found');
    this.name = 'LineHoursTablesMissingError';
  }
}

const dbCalls = {
  upsertLineHoursItem: vi.fn(),
  deleteLineHoursItem: vi.fn(),
  upsertLineHoursPerson: vi.fn(),
  deleteLineHoursPerson: vi.fn(),
};

let lineHoursResult: (() => Promise<{ items: unknown[]; people: string[] }>) | null = null;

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
  dataUpdatedAt: '2026-11-15T00:00:00.000Z',
};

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
  loadLineHoursData: () => lineHoursResult!(),
  upsertLineHoursItem: (...a: unknown[]) => {
    dbCalls.upsertLineHoursItem(...a);
    return Promise.resolve();
  },
  deleteLineHoursItem: (...a: unknown[]) => {
    dbCalls.deleteLineHoursItem(...a);
    return Promise.resolve();
  },
  upsertLineHoursPerson: (...a: unknown[]) => {
    dbCalls.upsertLineHoursPerson(...a);
    return Promise.resolve();
  },
  deleteLineHoursPerson: (...a: unknown[]) => {
    dbCalls.deleteLineHoursPerson(...a);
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
const setVal = (el: Element, v: string) => {
  (el as HTMLInputElement | HTMLSelectElement).value = v;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
const check = (el: Element, v: boolean) => {
  (el as HTMLInputElement).checked = v;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
const switchToLineHours = () => click($('[data-tab="linehours"]')!);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-15T12:00:00Z')); // a Sunday — before any shift opens
  dbCalls.upsertLineHoursItem.mockClear();
  dbCalls.deleteLineHoursItem.mockClear();
  dbCalls.upsertLineHoursPerson.mockClear();
  dbCalls.deleteLineHoursPerson.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Line Hours tab — migration not run yet', () => {
  it('shows the "run 04_line_hours.sql" message instead of crashing, and leaves other tabs working', async () => {
    lineHoursResult = () => Promise.reject(new LineHoursTablesMissingError());
    await boot();
    switchToLineHours();
    expect($('#panel-linehours')!.classList.contains('on')).toBe(true);
    expect($('#lhMissing')!.style.display).not.toBe('none');
    expect($('#lhBody')!.style.display).toBe('none');
    // Calendar tab is unaffected.
    click($('[data-tab="cal"]')!);
    expect($('#panel-cal')!.classList.contains('on')).toBe(true);
  });

  it('is reachable even while the shared hours tracker is off', async () => {
    lineHoursResult = () => Promise.reject(new LineHoursTablesMissingError());
    await boot();
    expect($('#app')!.classList.contains('hours-off')).toBe(true);
    switchToLineHours();
    expect($('#panel-linehours')!.classList.contains('on')).toBe(true);
  });
});

describe('Line Hours tab — tables present', () => {
  function seedState() {
    return {
      items: [
        {
          id: 'it1',
          name: 'EA 757',
          type: 'PO',
          date: '2026-11-12T15:00:00.000Z',
          hours: { 1: 4, 2: 2 },
          priority: false,
          done: {},
          updatedAt: '2026-11-12T15:00:00.000Z',
          updatedBy: 'Jared',
          note: '',
        },
      ],
      people: ['Jared', 'Allison', 'Aziel'],
    };
  }

  it('renders loaded items in the table and the month calendar', async () => {
    lineHoursResult = () => Promise.resolve(seedState());
    await boot();
    switchToLineHours();
    expect($('#lhBody')!.style.display).not.toBe('none');
    expect($('#lhMissing')!.style.display).toBe('none');
    const nameInputs = $$('#lhItemsTbl [data-lh-field="name"]');
    expect(nameInputs.map((i) => (i as HTMLInputElement).value)).toContain('EA 757');
    // "Editing as" is populated from line_hours_people.
    const opts = $$('#lhEditingAs option').map((o) => o.textContent);
    expect(opts).toEqual(['Jared', 'Allison', 'Aziel']);
    // Month calendar: Mon–Fri cells, each with 4 line slots; no 60-day GAP noise.
    const cells = $$('#lhCalendar .lh-cell-day');
    expect(cells.length).toBeGreaterThanOrEqual(20);
    expect(cells.length % 5).toBe(0);
    expect($$('#lhCalendar .lh-cell-day')[0].querySelectorAll('.lh-slot').length).toBe(4);
    expect($('#lhCalendar')!.textContent).not.toMatch(/GAP/);
  });

  it('"+ Add work" modal saves a Current item and it appears on the calendar', async () => {
    lineHoursResult = () => Promise.resolve({ items: [], people: ['Jared'] });
    await boot();
    switchToLineHours();
    click($('#lhAddWorkBtn')!);
    expect($('#lhItemOverlay')!.classList.contains('on')).toBe(true);
    setVal($('#lhfName')!, 'Dasher');
    setVal($('#lhfType')!, 'Current');
    setVal($('#lhfH2')!, '2.5');
    click($('#lhfSave')!);
    expect($('#lhItemOverlay')!.classList.contains('on')).toBe(false);
    expect(dbCalls.upsertLineHoursItem).toHaveBeenCalledTimes(1);
    const [saved] = dbCalls.upsertLineHoursItem.mock.calls[0];
    expect(saved.name).toBe('Dasher');
    expect(saved.hours).toEqual({ 2: 2.5 });
    expect(saved.updatedBy).toBe('Jared');
    // Calendar shows one merged busy bar labeled by hours, never the shipment name.
    expect($('#lhCalendar [data-lh-item]')).toBeNull();
    const bar = $('#lhCalendar [data-lh-busy]');
    expect(bar).not.toBeNull();
    expect($('#lhCalendar')!.textContent).not.toContain('Dasher');
    expect(bar!.textContent).toMatch(/^(\d+\.\dh)?$/);
    // Tapping it shows the detail line.
    click(bar!);
    expect(($('#lhPop') as HTMLElement).style.display).toBe('block');
    expect($('#lhPop')!.textContent).toContain('Line 2');
    expect($('#lhPop')!.textContent).toContain('Dasher');
  });

  it('an incoming item can be saved with arrival unknown and stays off the calendar', async () => {
    await boot();
    switchToLineHours();
    click($('#lhAddWorkBtn')!);
    setVal($('#lhfName')!, 'SF 910');
    setVal($('#lhfType')!, 'PO');
    ($('#lhfUnknown') as HTMLInputElement).checked = true;
    setVal($('#lhfH3')!, '1');
    click($('#lhfSave')!);
    expect($('#lhItemOverlay')!.classList.contains('on')).toBe(false);
    expect($('#lhItemsTbl')!.textContent).toContain('Arrival unknown');
    expect($('#lhSummaries')!.textContent).toContain('arrival unknown');
  });

  it('adding a new item calls upsertLineHoursItem and shows it in the table', async () => {
    lineHoursResult = () => Promise.resolve({ items: [], people: ['Jared'] });
    await boot();
    switchToLineHours();
    setVal($('#lhAddName')!, 'Scrape 42');
    setVal($('#lhAddType')!, 'Scrape');
    setVal($('#lhAddHrs1')!, '3');
    click($('#lhAddItemBtn')!);
    expect(dbCalls.upsertLineHoursItem).toHaveBeenCalledTimes(1);
    const [savedItem] = dbCalls.upsertLineHoursItem.mock.calls[0];
    expect(savedItem.name).toBe('Scrape 42');
    expect(savedItem.type).toBe('Scrape');
    expect(savedItem.hours[1]).toBe(3);
    expect($$('#lhItemsTbl [data-lh-field="name"]').map((i: any) => i.value)).toContain('Scrape 42');
  });

  it('toggling Done for one line stamps updatedBy from the Editing-as picker and saves only that line', async () => {
    lineHoursResult = () => Promise.resolve(seedState());
    await boot();
    switchToLineHours();
    setVal($('#lhEditingAs')!, 'Allison');
    const doneBox = $('#lhItemsTbl [data-lh-done="1"]')!;
    check(doneBox, true);
    expect(dbCalls.upsertLineHoursItem).toHaveBeenCalledTimes(1);
    const [savedItem] = dbCalls.upsertLineHoursItem.mock.calls[0];
    expect(savedItem.done[1]).toBe(true);
    expect(savedItem.done[2]).toBeFalsy();
    expect(savedItem.updatedBy).toBe('Allison');
  });

  it('deleting an item calls deleteLineHoursItem and removes its row', async () => {
    lineHoursResult = () => Promise.resolve(seedState());
    await boot();
    switchToLineHours();
    const spy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    click($('#lhItemsTbl [data-lh-delete]')!);
    expect(dbCalls.deleteLineHoursItem).toHaveBeenCalledWith('it1');
    expect($$('#lhItemsTbl [data-lh-field="name"]').length).toBe(0);
    spy.mockRestore();
  });

  it('Days off: adding an all-lines day blacks out every line that day', async () => {
    lineHoursResult = () => Promise.resolve(seedState());
    await boot();
    switchToLineHours();
    click($('#lhDaysOff')!);
    expect($('#lhOffOverlay')!.classList.contains('on')).toBe(true);
    setVal($('#lhoLabel')!, 'Holiday');
    setVal($('#lhoFrom')!, '2026-11-17');
    click($('#lhoAdd')!);
    expect($('#lhoErr')!.textContent).toBe('');
    expect($$('[data-lh-day="2026-11-17"] .lh-off').length).toBe(4);
    expect($('[data-lh-day="2026-11-17"] .lh-offtag')!.textContent).toBe('Holiday');
    expect($('#lhOffList')!.textContent).toContain('Holiday');
    expect($$('[data-lh-day="2026-11-18"] .lh-off').length).toBe(0);
    click($('#lhOffList [data-lh-del-off]')!);
    expect($$('[data-lh-day="2026-11-17"] .lh-off').length).toBe(0);
  });

  it('Days off: one line, part of a day', async () => {
    lineHoursResult = () => Promise.resolve(seedState());
    await boot();
    switchToLineHours();
    click($('#lhDaysOff')!);
    setVal($('#lhoFrom')!, '2026-11-18');
    check($('#lhoAllDay')!, false);
    setVal($('#lhoStart')!, '12:00');
    setVal($('#lhoEnd')!, '16:00');
    check($('#lhoAll')!, false);
    check($('[data-lh-oline="3"]')!, true);
    click($('#lhoAdd')!);
    expect($$('[data-lh-day="2026-11-18"] .lh-off').length).toBe(1);
    expect($('[data-lh-day="2026-11-18"] [data-lh-line="3"] .lh-off')).not.toBeNull();
    expect($('[data-lh-day="2026-11-18"] .lh-offtag')).toBeNull();
  });

  it('managing the name list adds and removes a person via the db surgical writes', async () => {
    lineHoursResult = () => Promise.resolve(seedState());
    await boot();
    switchToLineHours();
    click($('#lhManageNames')!);
    expect($('#lhNamesOverlay')!.classList.contains('on')).toBe(true);
    setVal($('#lhNewName')!, 'Crystal');
    click($('#lhAddNameBtn')!);
    expect(dbCalls.upsertLineHoursPerson).toHaveBeenCalledWith('Crystal', 3);
    const row = $$('#lhNamesList [data-lh-del-name]').find((b) => b.dataset.lhDelName === 'Aziel')!;
    click(row);
    expect(dbCalls.deleteLineHoursPerson).toHaveBeenCalledWith('Aziel');
  });
});

describe('Line Hours tab — shipment focus & calendar mapping', () => {
  // Two "Current" items on the same line queue back-to-back starting the next working moment
  // (Monday 2026-11-16, since the fake clock is a Sunday) — a single merged busy bar made up of
  // two shipments, which is exactly the case the segment dividers / focus mode exist for.
  function seedTwoItemsSameLine() {
    return {
      items: [
        {
          id: 'itA',
          name: 'Alpha Shipment',
          type: 'Current',
          date: null,
          hours: { 1: 4 },
          priority: false,
          done: {},
          updatedAt: '2026-11-15T12:00:00.000Z',
          updatedBy: 'Jared',
          note: '',
        },
        {
          id: 'itB',
          name: 'Beta Shipment',
          type: 'Current',
          date: null,
          hours: { 1: 3 },
          priority: false,
          done: {},
          updatedAt: '2026-11-15T12:00:00.000Z',
          updatedBy: 'Jared',
          note: '',
        },
        // A single-shipment block on a different line — used to confirm focus dims bars outside
        // the focused shipment, not just the other segment inside its own bar.
        {
          id: 'itC',
          name: 'Gamma Shipment',
          type: 'Current',
          date: null,
          hours: { 2: 1 },
          priority: false,
          done: {},
          updatedAt: '2026-11-15T12:00:00.000Z',
          updatedBy: 'Jared',
          note: '',
        },
      ],
      people: ['Jared'],
    };
  }

  const dayCell = () => $('[data-lh-day="2026-11-16"] [data-lh-line="1"]')!;

  it('splits a multi-shipment busy bar into per-shipment dividers, quiet by default', async () => {
    lineHoursResult = () => Promise.resolve(seedTwoItemsSameLine());
    await boot();
    switchToLineHours();
    const cell = dayCell();
    const segs = $$('[data-lh-seg]').filter((el) => cell.contains(el));
    expect(segs.length).toBe(2);
    expect(segs.map((s) => s.dataset.lhSeg)).toEqual(['itA', 'itB']);
    // No focus active: no highlight, no name leaking into the bar's own label.
    expect(cell.querySelector('.lh-seg-on')).toBeNull();
    expect(cell.textContent).not.toContain('Alpha Shipment');
    expect(cell.textContent).not.toContain('Beta Shipment');
  });

  it('focusing a shipment from the Line popup highlights its slice and dims everything else', async () => {
    lineHoursResult = () => Promise.resolve(seedTwoItemsSameLine());
    await boot();
    switchToLineHours();
    const bar = dayCell().querySelector('[data-lh-busy]')!;
    click(bar);
    expect(($('#lhPop') as HTMLElement).style.display).toBe('block');
    click($('#lhPop [data-lh-focus="itA"]')!);
    // The popup closes so it doesn't cover the days that just lit up.
    expect(($('#lhPop') as HTMLElement).style.display).not.toBe('block');
    expect(($('#lhFocusBar') as HTMLElement).style.display).not.toBe('none');
    expect($('#lhFocusBar')!.textContent).toContain('Alpha Shipment');
    const cell = dayCell();
    const segA = cell.querySelector('[data-lh-seg="itA"]')!;
    const segB = cell.querySelector('[data-lh-seg="itB"]')!;
    expect(segA.classList.contains('lh-seg-on')).toBe(true);
    expect(segB.classList.contains('lh-seg-dim')).toBe(true);
    expect(segA.textContent).toContain('Alpha Shipment');
    // A single-shipment bar on a different line (unrelated to the focused shipment) is dimmed too.
    const otherLineBar = $('[data-lh-day="2026-11-16"] [data-lh-line="2"] [data-lh-busy]');
    expect(otherLineBar!.classList.contains('lhb-dim')).toBe(true);
  });

  it('Esc and the focus chip both clear focus', async () => {
    lineHoursResult = () => Promise.resolve(seedTwoItemsSameLine());
    await boot();
    switchToLineHours();
    click(dayCell().querySelector('[data-lh-busy]')!);
    click($('#lhPop [data-lh-focus="itA"]')!);
    expect(($('#lhFocusBar') as HTMLElement).style.display).not.toBe('none');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(($('#lhFocusBar') as HTMLElement).style.display).toBe('none');
    expect(dayCell().querySelector('.lh-seg-on')).toBeNull();
    // Re-focus, then clear via the chip's ✕ button instead of Esc.
    click(dayCell().querySelector('[data-lh-busy]')!);
    click($('#lhPop [data-lh-focus="itA"]')!);
    expect(($('#lhFocusBar') as HTMLElement).style.display).not.toBe('none');
    click($('#lhFocusBar [data-lh-unfocus]')!);
    expect(($('#lhFocusBar') as HTMLElement).style.display).toBe('none');
  });

  it('clicking a shipment\'s own slice on the calendar focuses it and jumps to its work-list row', async () => {
    lineHoursResult = () => Promise.resolve(seedTwoItemsSameLine());
    await boot();
    switchToLineHours();
    const segB = dayCell().querySelector('[data-lh-seg="itB"]')!;
    click(segB);
    expect(($('#lhFocusBar') as HTMLElement).style.display).not.toBe('none');
    expect($('#lhFocusBar')!.textContent).toContain('Beta Shipment');
    let row: HTMLElement | null = null;
    for (const tr of $$('#lhItemsTbl tr.lhrow')) if (tr.dataset.id === 'itB') row = tr;
    expect(row).not.toBeNull();
    expect(row!.classList.contains('lh-row-flash')).toBe(true);
    vi.advanceTimersByTime(2000);
    expect(row!.classList.contains('lh-row-flash')).toBe(false);
  });

  it('clears focus when the focused shipment is deleted', async () => {
    lineHoursResult = () => Promise.resolve(seedTwoItemsSameLine());
    await boot();
    switchToLineHours();
    click(dayCell().querySelector('[data-lh-busy]')!);
    click($('#lhPop [data-lh-focus="itA"]')!);
    expect(($('#lhFocusBar') as HTMLElement).style.display).not.toBe('none');
    const spy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    let delBtn: HTMLElement | null = null;
    for (const tr of $$('#lhItemsTbl tr.lhrow')) {
      if (tr.dataset.id === 'itA') delBtn = tr.querySelector('[data-lh-delete]');
    }
    click(delBtn!);
    expect(dbCalls.deleteLineHoursItem).toHaveBeenCalledWith('itA');
    expect(($('#lhFocusBar') as HTMLElement).style.display).toBe('none');
    spy.mockRestore();
  });
});
