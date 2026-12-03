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
