import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { PROTOTYPE_BODY_HTML } from '../lib/prototype-body';
import { laTime, laParts, scheduleLane, type LineHoursItem } from '../lib/linehours';

// Mirrors lib/prototype.ts's lhPct/lhPctMin exactly: percent of the shared 7:00–16:00 day axis.
const LH_AX0 = 7 * 60,
  LH_AX1 = 16 * 60;
function expectedPct(dt: Date) {
  const p = laParts(dt);
  const m = p.hour * 60 + p.minute + (p.second || 0) / 60;
  return Math.max(0, Math.min(100, ((m - LH_AX0) / (LH_AX1 - LH_AX0)) * 100));
}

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
  updateLineHoursItemDate: vi.fn(),
  updateLineHoursItemHold: vi.fn(),
  deleteLineHoursItem: vi.fn(),
  upsertLineHoursPerson: vi.fn(),
  deleteLineHoursPerson: vi.fn(),
  setLineHoursItemOrder: vi.fn(),
  updateLineHoursItemSortOrder: vi.fn(),
  listLineHoursArchive: vi.fn(),
  restoreLineHoursArchive: vi.fn(),
};

let archiveListResult: unknown[] = [];
let archiveListShouldReject = false;
let archiveRestoreResult: () => unknown = () => ({
  id: 'restored-it',
  name: 'Restored',
  type: 'PO',
  date: null,
  hours: {},
  priority: false,
  done: {},
  updatedAt: '2026-11-15T12:00:00.000Z',
  updatedBy: undefined,
  note: '',
});

let holdColumnsMissingMock = false;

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
  updateLineHoursItemDate: (...a: unknown[]) => {
    dbCalls.updateLineHoursItemDate(...a);
    return Promise.resolve();
  },
  updateLineHoursItemHold: (...a: unknown[]) => {
    dbCalls.updateLineHoursItemHold(...a);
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
  setLineHoursItemOrder: (...a: unknown[]) => {
    dbCalls.setLineHoursItemOrder(...a);
    return Promise.resolve();
  },
  updateLineHoursItemSortOrder: (...a: unknown[]) => {
    dbCalls.updateLineHoursItemSortOrder(...a);
    return Promise.resolve();
  },
  isPoStatusColumnMissing: () => false,
  isHoldColumnsMissing: () => holdColumnsMissingMock,
  listLineHoursArchive: (...a: unknown[]) => {
    dbCalls.listLineHoursArchive(...a);
    if (archiveListShouldReject) return Promise.reject(new Error('boom'));
    return Promise.resolve(archiveListResult);
  },
  restoreLineHoursArchive: (...a: unknown[]) => {
    dbCalls.restoreLineHoursArchive(...a);
    return Promise.resolve(archiveRestoreResult());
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
  dbCalls.updateLineHoursItemDate.mockClear();
  dbCalls.updateLineHoursItemHold.mockClear();
  dbCalls.deleteLineHoursItem.mockClear();
  dbCalls.upsertLineHoursPerson.mockClear();
  dbCalls.deleteLineHoursPerson.mockClear();
  dbCalls.setLineHoursItemOrder.mockClear();
  dbCalls.updateLineHoursItemSortOrder.mockClear();
  dbCalls.listLineHoursArchive.mockClear();
  dbCalls.restoreLineHoursArchive.mockClear();
  holdColumnsMissingMock = false;
  archiveListResult = [];
  archiveListShouldReject = false;
});

afterEach(() => {
  vi.useRealTimers();
  baseDbState.events = [];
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

  it('long shipment names render in full (a wrapping textarea, not a clipped single-line input) and still save on edit', async () => {
    const longName = 'Mermaid Man And Barnacle Boy Shipment #1'; // 41 chars — would clip a single-line input
    lineHoursResult = () =>
      Promise.resolve({
        items: [{ ...seedState().items[0], name: longName }],
        people: ['Jared'],
      });
    await boot();
    switchToLineHours();
    const nameEl = $('#lhItemsTbl [data-lh-field="name"]') as HTMLTextAreaElement;
    expect(nameEl.tagName).toBe('TEXTAREA');
    expect(nameEl.value).toBe(longName); // full value held, not truncated
    setVal(nameEl, 'Renamed Long Shipment');
    expect(dbCalls.upsertLineHoursItem).toHaveBeenCalledTimes(1);
    const [saved] = dbCalls.upsertLineHoursItem.mock.calls[0];
    expect(saved.name).toBe('Renamed Long Shipment'); // same save path as any other field edit
  });

  // sync.py (main) matches OB workbooks by row name, so a stray \n/\r would quietly break that
  // match. Shift+Enter (textarea default) and a multi-line paste are the two ways one gets in —
  // see lhCleanName / the input & keydown listeners on #lhItemsTbl in lib/prototype.ts.
  describe('names never save a line break (see lhCleanName in lib/prototype.ts)', () => {
    // A native browser paste inserts the text itself and fires 'input' (there is deliberately no
    // paste listener: setting .value from script suppresses the 'change' that saves the row).
    function paste(el: HTMLTextAreaElement, text: string) {
      el.value = text;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }

    it('pasting "EA 940\\nfoo" into an existing row\'s name saves "EA 940 foo"', async () => {
      lineHoursResult = () => Promise.resolve(seedState());
      await boot();
      switchToLineHours();
      const nameEl = $('#lhItemsTbl [data-lh-field="name"]') as HTMLTextAreaElement;
      nameEl.value = '';
      paste(nameEl, 'EA 940\nfoo');
      expect(nameEl.value).toBe('EA 940 foo'); // cleaned live, at the paste point
      nameEl.dispatchEvent(new Event('change', { bubbles: true }));
      expect(dbCalls.upsertLineHoursItem).toHaveBeenCalledTimes(1);
      const [saved] = dbCalls.upsertLineHoursItem.mock.calls[0];
      expect(saved.name).toBe('EA 940 foo');
    });

    it('adding a new row cleans extra/trailing whitespace in the name before save (#lhAddName is a plain <input> — a real browser already strips an embedded \\n there, with no space left behind, so this covers the collapse/trim half of lhCleanName for that field)', async () => {
      lineHoursResult = () => Promise.resolve({ items: [], people: ['Jared'] });
      await boot();
      switchToLineHours();
      const addName = $('#lhAddName') as HTMLInputElement;
      addName.value = '  EA 940   foo  ';
      click($('#lhAddItemBtn')!);
      expect(dbCalls.upsertLineHoursItem).toHaveBeenCalledTimes(1);
      const [saved] = dbCalls.upsertLineHoursItem.mock.calls[0];
      expect(saved.name).toBe('EA 940 foo');
    });

    it('Shift+Enter in the name textarea commits the edit instead of inserting a newline', async () => {
      lineHoursResult = () => Promise.resolve(seedState());
      await boot();
      switchToLineHours();
      const nameEl = $('#lhItemsTbl [data-lh-field="name"]') as HTMLTextAreaElement;
      const blurSpy = vi.spyOn(nameEl, 'blur');
      const ev = new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true });
      nameEl.dispatchEvent(ev);
      expect(ev.defaultPrevented).toBe(true); // jsdom wouldn't insert a newline anyway — this is what stops a real browser from doing so
      expect(blurSpy).toHaveBeenCalled(); // blur -> 'change' -> save, same as plain Enter
      expect(nameEl.value).not.toContain('\n');
    });

    it('a name already stored with a newline renders on one line, with zero writes', async () => {
      lineHoursResult = () =>
        Promise.resolve({
          items: [{ ...seedState().items[0], name: 'EA 940\nfoo' }],
          people: ['Jared'],
        });
      await boot();
      switchToLineHours();
      const nameEl = $('#lhItemsTbl [data-lh-field="name"]') as HTMLTextAreaElement;
      expect(nameEl.value).toBe('EA 940 foo');
      expect(dbCalls.upsertLineHoursItem).not.toHaveBeenCalled(); // render must never write
    });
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
    expect(spy).toHaveBeenCalledWith('Clear this shipment? It moves to Archive.');
    expect(dbCalls.deleteLineHoursItem).toHaveBeenCalledWith('it1');
    expect($$('#lhItemsTbl [data-lh-field="name"]').length).toBe(0);
    spy.mockRestore();
  });

  it('declining the clear confirm leaves the item in place and never calls deleteLineHoursItem', async () => {
    lineHoursResult = () => Promise.resolve(seedState());
    await boot();
    switchToLineHours();
    const spy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    click($('#lhItemsTbl [data-lh-delete]')!);
    expect(spy).toHaveBeenCalledWith('Clear this shipment? It moves to Archive.');
    expect(dbCalls.deleteLineHoursItem).not.toHaveBeenCalled();
    expect($$('#lhItemsTbl [data-lh-field="name"]').length).toBe(1);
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
    // The panel is docked above the calendar, not a floating popup, so it stays open.
    expect(($('#lhPop') as HTMLElement).style.display).toBe('block');
    expect(($('#lhFocusBar') as HTMLElement).style.display).not.toBe('none');
    expect($('#lhFocusBar')!.textContent).toContain('Alpha Shipment');
    const cell = dayCell();
    const segA = cell.querySelector('[data-lh-seg="itA"]')!;
    const segB = cell.querySelector('[data-lh-seg="itB"]')!;
    expect(segA.classList.contains('lh-seg-on')).toBe(true);
    expect(segB.classList.contains('lh-seg-dim')).toBe(true);
    // Focused labels show hours only, never the name — the name lives in the chip/tooltip.
    expect(segA.textContent).toContain('4.0h');
    expect(segA.textContent).not.toContain('Alpha Shipment');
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

  it('clicking a shipment\'s own slice on the calendar focuses it without jumping the page', async () => {
    lineHoursResult = () => Promise.resolve(seedTwoItemsSameLine());
    await boot();
    switchToLineHours();
    const segB = dayCell().querySelector('[data-lh-seg="itB"]')!;
    click(segB);
    expect(($('#lhFocusBar') as HTMLElement).style.display).not.toBe('none');
    expect($('#lhFocusBar')!.textContent).toContain('Beta Shipment');
    // No automatic scroll/flash to the work list — that only happens via "Show in list".
    let row: HTMLElement | null = null;
    for (const tr of $$('#lhItemsTbl tr.lhrow')) if (tr.dataset.id === 'itB') row = tr;
    expect(row).not.toBeNull();
    expect(row!.classList.contains('lh-row-flash')).toBe(false);
  });

  it('"Show in list" on a panel row jumps to and flashes its work-list row', async () => {
    lineHoursResult = () => Promise.resolve(seedTwoItemsSameLine());
    await boot();
    switchToLineHours();
    click(dayCell().querySelector('[data-lh-seg="itB"]')!);
    click($('#lhPop [data-lh-show="itB"]')!);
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
    expect(spy).toHaveBeenCalledWith('Clear this shipment? It moves to Archive.');
    expect(dbCalls.deleteLineHoursItem).toHaveBeenCalledWith('itA');
    expect(($('#lhFocusBar') as HTMLElement).style.display).toBe('none');
    spy.mockRestore();
  });

  it('the edit modal\'s Delete button shows the same archive confirm text and clears the shipment', async () => {
    lineHoursResult = () => Promise.resolve(seedTwoItemsSameLine());
    await boot();
    switchToLineHours();
    click(dayCell().querySelector('[data-lh-busy]')!);
    click($('#lhPop [data-lh-edit="itA"]')!);
    expect($('#lhItemOverlay')!.classList.contains('on')).toBe(true);
    const spy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    click($('#lhfDelete')!);
    expect(spy).toHaveBeenCalledWith('Clear this shipment? It moves to Archive.');
    expect(dbCalls.deleteLineHoursItem).toHaveBeenCalledWith('itA');
    expect($('#lhItemOverlay')!.classList.contains('on')).toBe(false);
    spy.mockRestore();
  });

  it('tapping a line summary card opens the docked panel for that line, with nothing focused', async () => {
    lineHoursResult = () => Promise.resolve(seedTwoItemsSameLine());
    await boot();
    switchToLineHours();
    click($('.lh-sum[data-lh-line="1"]')!);
    expect(($('#lhPop') as HTMLElement).style.display).toBe('block');
    expect($('#lhPop')!.textContent).toContain('Line 1');
    expect(($('#lhFocusBar') as HTMLElement).style.display).toBe('none');
    expect(dayCell().querySelector('.lh-seg-on')).toBeNull();
  });

  it('tapping a single-shipment bar opens its panel and focuses the one shipment', async () => {
    lineHoursResult = () => Promise.resolve(seedTwoItemsSameLine());
    await boot();
    switchToLineHours();
    const soleBarSelector = '[data-lh-day="2026-11-16"] [data-lh-line="2"] [data-lh-busy]';
    click($(soleBarSelector)!);
    expect(($('#lhPop') as HTMLElement).style.display).toBe('block');
    expect($('#lhPop')!.textContent).toContain('Line 2');
    expect(($('#lhFocusBar') as HTMLElement).style.display).not.toBe('none');
    expect($('#lhFocusBar')!.textContent).toContain('Gamma Shipment');
    // The calendar re-renders on focus, so re-query rather than reuse the pre-click node.
    const focused = $(soleBarSelector)!;
    expect(focused.classList.contains('lh-seg-on')).toBe(true);
    // Hours-only label, even on a sole-shipment bar — the name lives in the chip/tooltip only.
    expect(focused.textContent).toContain('1.0h');
    expect(focused.textContent).not.toContain('Gamma Shipment');
  });

  it('a focused incoming slice gets the same lh-seg-on class as a focused floor slice — no outline-only variant', async () => {
    lineHoursResult = () =>
      Promise.resolve({
        items: [
          {
            id: 'itP',
            name: 'PO Shipment',
            type: 'PO',
            date: '2026-11-17T15:00:00.000Z',
            hours: { 3: 2 },
            priority: false,
            done: {},
            updatedAt: '2026-11-15T12:00:00.000Z',
            updatedBy: 'Jared',
            note: '',
          },
        ],
        people: ['Jared'],
      });
    await boot();
    switchToLineHours();
    const barSelector = '[data-lh-line="3"] [data-lh-busy]';
    const bar = $(barSelector)!;
    expect(bar.classList.contains('lhb-in')).toBe(true);
    click(bar);
    const focused = $(barSelector)!;
    // Same class name marks focus regardless of on-floor vs incoming vs unconfirmed kind — no
    // separate outline-only variant exists.
    expect(focused.classList.contains('lh-seg-on')).toBe(true);
    expect(focused.classList.contains('lhb-in')).toBe(true);
    expect(focused.className).not.toMatch(/outline/i);
  });

  it('tapping the focused row in the panel again unfocuses it', async () => {
    lineHoursResult = () => Promise.resolve(seedTwoItemsSameLine());
    await boot();
    switchToLineHours();
    click(dayCell().querySelector('[data-lh-busy]')!);
    click($('#lhPop [data-lh-focus="itA"]')!);
    expect(($('#lhFocusBar') as HTMLElement).style.display).not.toBe('none');
    click($('#lhPop [data-lh-focus="itA"]')!);
    expect(($('#lhFocusBar') as HTMLElement).style.display).toBe('none');
    expect(dayCell().querySelector('.lh-seg-on')).toBeNull();
  });

  it('tapping a bar on a different line switches the panel and focuses the new shipment', async () => {
    lineHoursResult = () => Promise.resolve(seedTwoItemsSameLine());
    await boot();
    switchToLineHours();
    click(dayCell().querySelector('[data-lh-busy]')!);
    click($('#lhPop [data-lh-focus="itA"]')!);
    expect($('#lhPop')!.textContent).toContain('Line 1');
    expect($('#lhFocusBar')!.textContent).toContain('Alpha Shipment');
    const otherLineBarSelector = '[data-lh-day="2026-11-16"] [data-lh-line="2"] [data-lh-busy]';
    click($(otherLineBarSelector)!);
    expect($('#lhPop')!.textContent).toContain('Line 2');
    expect($('#lhFocusBar')!.textContent).toContain('Gamma Shipment');
    expect($(otherLineBarSelector)!.classList.contains('lh-seg-on')).toBe(true);
  });

  it('Esc and the panel\'s close button both close the panel and clear focus', async () => {
    lineHoursResult = () => Promise.resolve(seedTwoItemsSameLine());
    await boot();
    switchToLineHours();
    click(dayCell().querySelector('[data-lh-busy]')!);
    click($('#lhPop [data-lh-focus="itA"]')!);
    expect(($('#lhPop') as HTMLElement).style.display).toBe('block');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(($('#lhPop') as HTMLElement).style.display).toBe('none');
    expect(($('#lhFocusBar') as HTMLElement).style.display).toBe('none');
    // Reopen, then close via the panel's own ✕ button instead of Esc.
    click(dayCell().querySelector('[data-lh-busy]')!);
    click($('#lhPop [data-lh-focus="itA"]')!);
    expect(($('#lhPop') as HTMLElement).style.display).toBe('block');
    click($('#lhPop [data-lh-popclose]')!);
    expect(($('#lhPop') as HTMLElement).style.display).toBe('none');
    expect(($('#lhFocusBar') as HTMLElement).style.display).toBe('none');
  });

  it('scrolling does not close the docked panel', async () => {
    lineHoursResult = () => Promise.resolve(seedTwoItemsSameLine());
    await boot();
    switchToLineHours();
    click(dayCell().querySelector('[data-lh-busy]')!);
    expect(($('#lhPop') as HTMLElement).style.display).toBe('block');
    window.dispatchEvent(new Event('scroll'));
    document.dispatchEvent(new Event('scroll'));
    expect(($('#lhPop') as HTMLElement).style.display).toBe('block');
  });

  it('clicking idle, out-of-work, an empty day and days-off still opens the right dialog', async () => {
    lineHoursResult = () => Promise.resolve(seedTwoItemsSameLine());
    await boot();
    switchToLineHours();
    // Idle / out-of-work fill on line 1 opens the add-work modal prefilled at that time.
    const fill = $('[data-lh-day="2026-11-16"] [data-lh-line="1"] [data-lh-fill]');
    if (fill) {
      click(fill);
      expect($('#lhItemOverlay')!.classList.contains('on')).toBe(true);
      $('#lhItemOverlay')!.classList.remove('on');
    }
    // An empty line-4 day cell (no shipments scheduled) opens the add-work modal too.
    const emptyCell = $('[data-lh-day="2026-11-16"] [data-lh-line="4"]')!.closest('[data-lh-day]')!;
    click(emptyCell);
    expect($('#lhItemOverlay')!.classList.contains('on')).toBe(true);
    $('#lhItemOverlay')!.classList.remove('on');
    // Days off opens the days-off overlay via the toolbar button, unaffected by the panel rewrite.
    click($('#lhDaysOff')!);
    expect($('#lhOffOverlay')!.classList.contains('on')).toBe(true);
  });

  // Regression for a bug where a sole-focused, single-shipment bar's hours label rendered
  // blank in a real browser (jsdom has no layout, so it never caught this): lhFitFocusLabels'
  // second pass measured every `.lhb > span` against the bar's width, but `.lh-seg-lbl` is
  // `position:absolute;inset:0` — its bounding box is the whole bar, not its text, so it always
  // looked "too wide to fit" and got blanked right after the first pass had set it correctly.
  it('does not blank a sole-focused bar\'s hours label when `.lh-seg-lbl`\'s box is the full bar width', async () => {
    lineHoursResult = () => Promise.resolve(seedTwoItemsSameLine());
    await boot();
    switchToLineHours();
    const soleBarSelector = '[data-lh-day="2026-11-16"] [data-lh-line="2"] [data-lh-busy]';
    click($(soleBarSelector)!);
    const bar = $(soleBarSelector)!;
    const lbl = bar.querySelector('.lh-seg-lbl') as HTMLElement;
    expect(lbl).not.toBeNull();
    expect(lbl.dataset.lhLbl).toBe('1.0h');
    // Simulate real-browser layout: the bar is 100px wide, the label's text is a few px wide
    // (fits easily) but its absolutely-positioned bounding box reports the full bar width.
    Object.defineProperty(bar, 'clientWidth', { value: 100, configurable: true });
    Object.defineProperty(lbl, 'clientWidth', { value: 40, configurable: true });
    Object.defineProperty(lbl, 'scrollWidth', { value: 30, configurable: true });
    lbl.getBoundingClientRect = () => ({ width: 100 }) as DOMRect;
    window.dispatchEvent(new Event('resize'));
    expect(lbl.textContent).toBe('1.0h');
  });

  // Regression for focus slivers overlapping their neighbours: a bar's left/width must come
  // straight from its start/end within the 7:00-16:00 day axis, with no minimum-width floor
  // inflating it past its true position (see lhBar / lhChipsForDay in lib/prototype.ts).
  it('a single full-day block sits at exactly 0%-100%, with no inward offset at 7:00 or 16:00', async () => {
    const soloState = {
      items: [
        {
          id: 'solo',
          name: 'Solo Shipment',
          type: 'Current',
          date: null,
          hours: { 1: 8 }, // 8 working hours == the whole Mon-Thu shift, breaks included
          priority: false,
          done: {},
          updatedAt: '2026-11-15T12:00:00.000Z',
          updatedBy: 'Jared',
          note: '',
        },
      ],
      people: ['Jared'],
    };
    lineHoursResult = () => Promise.resolve(soloState);
    await boot();
    switchToLineHours();
    const now = new Date();
    const segs = scheduleLane(soloState.items as unknown as LineHoursItem[], 1, now).filter((s) => s.kind !== 'gap');
    expect(segs).toHaveLength(1);
    expect(expectedPct(segs[0].start)).toBeCloseTo(0, 5);
    expect(expectedPct(segs[0].end)).toBeCloseTo(100, 5);
    const bar = $('[data-lh-day="2026-11-16"] [data-lh-line="1"] [data-lh-busy]')!;
    expect(parseFloat(bar.style.left)).toBeCloseTo(0, 5);
    expect(parseFloat(bar.style.left) + parseFloat(bar.style.width)).toBeCloseTo(100, 5);
  });

  it('a 6-minute slice inside a merged block sits in its exact share and never overlaps its neighbour', async () => {
    const state = {
      items: [
        {
          id: 'tiny',
          name: 'Tiny Shipment',
          type: 'Current',
          date: null,
          hours: { 1: 0.1 }, // 6 minutes
          priority: false,
          done: {},
          updatedAt: '2026-11-15T12:00:00.000Z',
          updatedBy: 'Jared',
          note: '',
        },
        {
          id: 'big',
          name: 'Big Shipment',
          type: 'Current',
          date: null,
          hours: { 1: 2 },
          priority: false,
          done: {},
          updatedAt: '2026-11-15T12:00:00.000Z',
          updatedBy: 'Jared',
          note: '',
        },
      ],
      people: ['Jared'],
    };
    lineHoursResult = () => Promise.resolve(state);
    await boot();
    switchToLineHours();
    const now = new Date();
    const segs = scheduleLane(state.items as unknown as LineHoursItem[], 1, now).filter((s) => s.kind !== 'gap');
    const tinySeg = segs.find((s) => s.itemId === 'tiny')!;
    const bigSeg = segs.find((s) => s.itemId === 'big')!;

    const cell = () => $('[data-lh-day="2026-11-16"] [data-lh-line="1"]')!;
    const composeAbs = (itemId: string) => {
      const block = cell().querySelector('[data-lh-busy]') as HTMLElement;
      const blockL = parseFloat(block.style.left),
        blockW = parseFloat(block.style.width);
      const inner = cell().querySelector(`[data-lh-seg="${itemId}"]`) as HTMLElement;
      const l = blockL + (parseFloat(inner.style.left) / 100) * blockW;
      const w = (parseFloat(inner.style.width) / 100) * blockW;
      return { l, w };
    };

    const tiny = composeAbs('tiny');
    const big = composeAbs('big');
    expect(tiny.l).toBeCloseTo(expectedPct(tinySeg.start), 3);
    expect(tiny.l + tiny.w).toBeCloseTo(expectedPct(tinySeg.end), 3);
    expect(big.l).toBeCloseTo(expectedPct(bigSeg.start), 3);
    expect(big.l + big.w).toBeCloseTo(expectedPct(bigSeg.end), 3);
    // Touching exactly at the boundary, never overlapping.
    expect(tiny.l + tiny.w).toBeCloseTo(big.l, 3);

    // Focusing the tiny slice must not stretch it into big's territory.
    click(cell().querySelector('[data-lh-seg="tiny"]')!);
    expect(cell().querySelector('[data-lh-seg="tiny"]')!.classList.contains('lh-seg-on')).toBe(true);
    const tinyFocused = composeAbs('tiny');
    const bigFocused = composeAbs('big');
    expect(tinyFocused.l).toBeCloseTo(expectedPct(tinySeg.start), 3);
    expect(tinyFocused.l + tinyFocused.w).toBeCloseTo(expectedPct(tinySeg.end), 3);
    expect(tinyFocused.l + tinyFocused.w).toBeCloseTo(bigFocused.l, 3);
  });
});

describe('Line Hours tab — CONFIRMED vs TENTATIVE incoming POs (see lib/poconfirm.ts)', () => {
  function mkPoItem(over: Record<string, unknown> & { id: string; name: string }) {
    return {
      type: 'PO',
      date: null,
      hours: { 1: 1 },
      priority: false,
      done: {},
      updatedAt: '2026-11-15T12:00:00.000Z',
      updatedBy: 'Jared',
      note: '',
      ...over,
    };
  }

  it('a Scrape with "Arrival unknown" (no date) shows Arrival unknown, never CONFIRMED; a dated Scrape stays Confirmed', async () => {
    baseDbState.events = [];
    lineHoursResult = () =>
      Promise.resolve({
        items: [
          mkPoItem({ id: 'scrUnk', name: 'Scrape 12.28', type: 'Scrape', date: null, hours: { 1: 3 } }),
          mkPoItem({ id: 'scrDated', name: 'Scrape 12.21', type: 'Scrape', date: '2026-12-21T15:00:00.000Z', hours: { 1: 2 } }),
        ],
        people: ['Jared'],
      });
    await boot();
    switchToLineHours();
    const unk = $('tr.lhrow[data-id="scrUnk"] .lh-pill-row')!;
    expect(unk).not.toBeNull();
    expect(unk.querySelector('.lh-pill-conf')).toBeNull();
    expect(unk.textContent).not.toMatch(/confirmed/i);
    expect(unk.textContent).toContain('Arrival unknown');
    const dated = $('tr.lhrow[data-id="scrDated"] .lh-pill-row')!;
    expect(dated.querySelector('.lh-pill-conf')!.textContent).toBe('Confirmed');
  });

  it('shows a Confirmed pill with the calendar\'s date/time, and the link opens that calendar event', async () => {
    baseDbState.events = [{ id: 601, type: 'inbound', date: '2026-11-20', ship: 'EA 916 - 11AM' }];
    lineHoursResult = () =>
      Promise.resolve({
        items: [mkPoItem({ id: 'poA', name: 'EA 916', date: '2026-11-20T15:00:00.000Z', hours: { 1: 4 } })],
        people: ['Jared'],
      });
    await boot();
    switchToLineHours();
    const pill = $('tr.lhrow[data-id="poA"] .lh-pill-row')!;
    expect(pill).not.toBeNull();
    expect(pill.querySelector('.lh-pill-conf')!.textContent).toBe('Confirmed');
    expect(pill.textContent).toContain('11/20');
    expect(pill.textContent).toContain('11:00a');
    expect(pill.querySelector('.lh-pill-mismatch')).toBeNull();
    const link = pill.querySelector('[data-lh-openev]') as HTMLButtonElement;
    expect(link).not.toBeNull();
    click(link);
    expect($('#panel-cal')!.classList.contains('on')).toBe(true);
    expect($('#evOverlay')!.classList.contains('on')).toBe(true);
    expect(($('#evShip') as HTMLInputElement).value).toBe('EA 916 - 11AM');
  });

  it('shows Confirmed · time TBA, plus a "calendar says" mismatch note when the item\'s own date disagrees', async () => {
    baseDbState.events = [{ id: 602, type: 'inbound', date: '2026-12-04', ship: 'Heartbeat 906' }];
    lineHoursResult = () =>
      Promise.resolve({
        items: [
          mkPoItem({ id: 'poB', name: 'HS 906', date: '2026-11-20T15:00:00.000Z', hours: { 2: 3 } }),
        ],
        people: ['Jared'],
      });
    await boot();
    switchToLineHours();
    const pill = $('tr.lhrow[data-id="poB"] .lh-pill-row')!;
    expect(pill.querySelector('.lh-pill-conf')!.textContent).toBe('Confirmed');
    expect(pill.textContent).toContain('time TBA');
    expect(pill.querySelector('.lh-pill-mismatch')!.textContent).toContain('12/04');
  });

  it('shows Tentative with "no calendar event" when nothing on the calendar matches', async () => {
    lineHoursResult = () =>
      Promise.resolve({
        items: [
          mkPoItem({ id: 'poC', name: 'EA 999', date: '2026-11-21T15:00:00.000Z', hours: { 3: 2 } }),
        ],
        people: ['Jared'],
      });
    await boot();
    switchToLineHours();
    const pill = $('tr.lhrow[data-id="poC"] .lh-pill-row')!;
    expect(pill.querySelector('.lh-pill-tent')!.textContent).toBe('Tentative');
    expect(pill.querySelector('.lh-pill-noev')!.textContent).toBe('no calendar event');
    expect(pill.querySelector('[data-lh-openev]')).toBeNull();
  });

  it('a confirmed incoming bar gets the lhb-poconf modifier and "confirmed" in its tooltip', async () => {
    baseDbState.events = [{ id: 603, type: 'inbound', date: '2026-11-17', ship: 'EA 916 - 7AM' }];
    lineHoursResult = () =>
      Promise.resolve({
        items: [
          mkPoItem({ id: 'itP', name: 'EA 916', date: '2026-11-17T15:00:00.000Z', hours: { 3: 2 } }),
        ],
        people: ['Jared'],
      });
    await boot();
    switchToLineHours();
    const bar = $('[data-lh-line="3"] [data-lh-busy]')!;
    expect(bar.classList.contains('lhb-in')).toBe(true);
    expect(bar.classList.contains('lhb-poconf')).toBe(true);
    expect(bar.classList.contains('lhb-potent')).toBe(false);
    expect(bar.getAttribute('title')).toContain('confirmed');
  });

  it('a tentative incoming bar (no calendar match) gets the lhb-potent modifier and "tentative" in its tooltip', async () => {
    lineHoursResult = () =>
      Promise.resolve({
        items: [
          mkPoItem({ id: 'itQ', name: 'EA 999', date: '2026-11-17T15:00:00.000Z', hours: { 3: 2 } }),
        ],
        people: ['Jared'],
      });
    await boot();
    switchToLineHours();
    const bar = $('[data-lh-line="3"] [data-lh-busy]')!;
    expect(bar.classList.contains('lhb-in')).toBe(true);
    expect(bar.classList.contains('lhb-potent')).toBe(true);
    expect(bar.classList.contains('lhb-poconf')).toBe(false);
    expect(bar.getAttribute('title')).toContain('tentative');
  });

  it('line summary shows a confirmed/tentative split once both exist on a line', async () => {
    baseDbState.events = [{ id: 604, type: 'inbound', date: '2026-11-20', ship: 'EA 916 - 11AM' }];
    lineHoursResult = () =>
      Promise.resolve({
        items: [
          mkPoItem({ id: 'poConf', name: 'EA 916', date: '2026-11-20T15:00:00.000Z', hours: { 1: 4 } }),
          mkPoItem({ id: 'poTent', name: 'EA 999', date: '2026-11-22T15:00:00.000Z', hours: { 1: 2 } }),
        ],
        people: ['Jared'],
      });
    await boot();
    switchToLineHours();
    const card = $('.lh-sum[data-lh-line="1"]')!;
    expect(card.textContent).toContain('4.0h');
    expect(card.textContent).toContain('✓');
    expect(card.textContent).toContain('2.0h');
    expect(card.textContent).toContain('tent');
    expect(card.textContent).not.toMatch(/\d+\.\dh scheduled/);
  });

  it('line summary falls back to the plain "scheduled" total when nothing is tentative', async () => {
    lineHoursResult = () =>
      Promise.resolve({
        items: [
          {
            id: 'cur1',
            name: 'Floor Shipment',
            type: 'Current',
            date: null,
            hours: { 1: 4 },
            priority: false,
            done: {},
            updatedAt: '2026-11-15T12:00:00.000Z',
            updatedBy: 'Jared',
            note: '',
          },
        ],
        people: ['Jared'],
      });
    await boot();
    switchToLineHours();
    const card = $('.lh-sum[data-lh-line="1"]')!;
    expect(card.textContent).toContain('scheduled');
    expect(card.textContent).not.toContain('tent');
  });

  it('a no-date item matching an inbound+time event is Arrival unknown, never Confirmed (HS 906 regression)', async () => {
    baseDbState.events = [{ id: 605, type: 'inbound', date: '2026-12-04', ship: 'Heartbeat 906 -10 AM' }];
    lineHoursResult = () =>
      Promise.resolve({
        items: [mkPoItem({ id: 'poHS906', name: 'HS 906', date: null, po_status: null, hours: { 1: 3 } })],
        people: ['Jared'],
      });
    await boot();
    switchToLineHours();
    const pill = $('tr.lhrow[data-id="poHS906"] .lh-pill-row')!;
    expect(pill.querySelector('.lh-pill-conf')).toBeNull();
    expect(pill.querySelector('.lh-pill-tent')!.textContent).toBe('Arrival unknown');
    expect(pill.textContent).not.toContain('12/04');
    expect(pill.querySelector('.lh-pill-mismatch')).toBeNull();
    // Still off the calendar — no effective arrival was manufactured from the event.
    expect($('#lhCalendar')!.textContent).not.toContain('HS 906');
  });

  it('Scrape rows never show "no calendar event" (nit: only PO rows need a calendar match)', async () => {
    lineHoursResult = () =>
      Promise.resolve({
        items: [mkPoItem({ id: 'scr1', name: 'Scrape 42', type: 'Scrape', date: '2026-11-20T15:00:00.000Z', hours: { 1: 2 } })],
        people: ['Jared'],
      });
    await boot();
    switchToLineHours();
    const pill = $('tr.lhrow[data-id="scr1"] .lh-pill-row')!;
    expect(pill.querySelector('.lh-pill-conf')!.textContent).toBe('Confirmed');
    expect(pill.querySelector('.lh-pill-noev')).toBeNull();
    expect(pill.textContent).not.toContain('no calendar event');
  });

  it('a manual po_status="confirmed" override beats the calendar, shows "· manual ✋" and an ↺ auto revert button', async () => {
    lineHoursResult = () =>
      Promise.resolve({
        items: [
          mkPoItem({
            id: 'poManual',
            name: 'SF 910',
            date: '2026-11-21T15:00:00.000Z',
            po_status: 'confirmed',
            hours: { 1: 2 },
          }),
        ],
        people: ['Jared'],
      });
    await boot();
    switchToLineHours();
    const pill = $('tr.lhrow[data-id="poManual"] .lh-pill-row')!;
    expect(pill.querySelector('.lh-pill-conf')!.textContent).toBe('Confirmed');
    expect(pill.querySelector('.lh-pill-manual')!.textContent).toContain('manual ✋');
    const revert = pill.querySelector('[data-lh-poauto="poManual"]') as HTMLButtonElement;
    expect(revert).not.toBeNull();
    click(revert);
    expect(dbCalls.upsertLineHoursItem).toHaveBeenCalled();
    const [saved] = dbCalls.upsertLineHoursItem.mock.calls.at(-1)!;
    expect(saved.po_status).toBeNull();
    const pillAfter = $('tr.lhrow[data-id="poManual"] .lh-pill-row')!;
    expect(pillAfter.querySelector('.lh-pill-manual')).toBeNull();
    expect(pillAfter.querySelector('[data-lh-poauto]')).toBeNull();
  });

  it('the edit dialog\'s Arrival status select reflects a manual override and is enabled when the column is present', async () => {
    lineHoursResult = () =>
      Promise.resolve({
        items: [
          mkPoItem({
            id: 'poManual2',
            name: 'SF 910',
            date: '2026-11-21T15:00:00.000Z',
            po_status: 'tentative',
            hours: { 1: 2 },
          }),
        ],
        people: ['Jared'],
      });
    await boot();
    switchToLineHours();
    const bar = $('[data-lh-line="1"] [data-lh-busy]')!;
    click(bar);
    expect(($('#lhPop') as HTMLElement).style.display).toBe('block');
    click($('#lhPop [data-lh-edit="poManual2"]')!);
    expect($('#lhItemOverlay')!.classList.contains('on')).toBe(true);
    expect(($('#lhfPoStatus') as HTMLSelectElement).value).toBe('tentative');
    expect(($('#lhfPoStatus') as HTMLSelectElement).disabled).toBe(false);
    expect(($('#lhfPoStatusHint') as HTMLElement).style.display).toBe('none');
    // Switching to Confirmed and saving applies the override.
    setVal($('#lhfPoStatus')!, 'confirmed');
    click($('#lhfSave')!);
    const [saved] = dbCalls.upsertLineHoursItem.mock.calls.at(-1)!;
    expect(saved.po_status).toBe('confirmed');
  });

  it('when the po_status column is missing (rows lack the key), the Arrival status select is disabled with a hint, and the item is treated as Auto', async () => {
    lineHoursResult = () =>
      Promise.resolve({
        items: [mkPoItem({ id: 'poNoCol', name: 'EA 916', date: '2026-11-20T15:00:00.000Z', hours: { 1: 4 } })],
        people: ['Jared'],
      });
    await boot();
    switchToLineHours();
    const pill = $('tr.lhrow[data-id="poNoCol"] .lh-pill-row')!;
    expect(pill.querySelector('.lh-pill-manual')).toBeNull();
    const bar = $('[data-lh-line="1"] [data-lh-busy]')!;
    click(bar);
    click($('#lhPop [data-lh-edit="poNoCol"]')!);
    expect(($('#lhfPoStatus') as HTMLSelectElement).value).toBe('auto');
    expect(($('#lhfPoStatus') as HTMLSelectElement).disabled).toBe(true);
    expect(($('#lhfPoStatusHint') as HTMLElement).style.display).toBe('');
    expect($('#lhfPoStatusHint')!.textContent).toContain('database update (08)');
    // Saving while the control is disabled/missing must not fabricate an override.
    click($('#lhfSave')!);
    const [saved] = dbCalls.upsertLineHoursItem.mock.calls.at(-1)!;
    expect(saved.po_status).toBeUndefined();
  });

  it('an unrelated inline edit (hours) preserves an existing manual po_status rather than nulling it out', async () => {
    lineHoursResult = () =>
      Promise.resolve({
        items: [
          mkPoItem({
            id: 'poKeep',
            name: 'SF 910',
            date: '2026-11-21T15:00:00.000Z',
            po_status: 'confirmed',
            hours: { 1: 2 },
          }),
        ],
        people: ['Jared'],
      });
    await boot();
    switchToLineHours();
    const hrsInput = $('tr.lhrow[data-id="poKeep"] [data-lh-hrs="1"]')!;
    setVal(hrsInput, '5');
    expect(dbCalls.upsertLineHoursItem).toHaveBeenCalled();
    const [saved] = dbCalls.upsertLineHoursItem.mock.calls.at(-1)!;
    expect(saved.hours[1]).toBe(5);
    expect(saved.po_status).toBe('confirmed');
  });
  it('PO work-list rows have an inline Arrival status select; an undated PO can be forced to Confirmed and back to Auto', async () => {
    lineHoursResult = () =>
      Promise.resolve({
        items: [
          mkPoItem({ id: 'poInline', name: 'HS 906', date: null, po_status: null, hours: { 1: 3 } }),
          mkPoItem({ id: 'scrInline', name: 'Scrape 12.07', type: 'Scrape', po_status: null, hours: { 2: 2 } }),
        ],
        people: ['Jared'],
      });
    await boot();
    switchToLineHours();
    const sel = $('tr.lhrow[data-id="poInline"] [data-lh-field="po_status"]') as HTMLSelectElement;
    expect(sel).not.toBeNull();
    expect(sel.disabled).toBe(false);
    expect(sel.value).toBe('auto');
    expect($('tr.lhrow[data-id="scrInline"] [data-lh-field="po_status"]')).toBeNull();
    setVal(sel, 'confirmed');
    let [saved] = dbCalls.upsertLineHoursItem.mock.calls.at(-1)!;
    expect(saved.po_status).toBe('confirmed');
    expect($('tr.lhrow[data-id="poInline"] .lh-pill-row')!.textContent).toMatch(/CONFIRMED/i);
    setVal($('tr.lhrow[data-id="poInline"] [data-lh-field="po_status"]')!, 'auto');
    [saved] = dbCalls.upsertLineHoursItem.mock.calls.at(-1)!;
    expect(saved.po_status).toBeNull();
  });

  it('the inline Arrival status select is disabled with the migration hint when the column is missing', async () => {
    lineHoursResult = () =>
      Promise.resolve({
        items: [mkPoItem({ id: 'poInlineNoCol', name: 'EA 916', date: '2026-11-20T15:00:00.000Z', hours: { 1: 4 } })],
        people: ['Jared'],
      });
    await boot();
    switchToLineHours();
    const sel = $('tr.lhrow[data-id="poInlineNoCol"] [data-lh-field="po_status"]') as HTMLSelectElement;
    expect(sel.disabled).toBe(true);
    expect(sel.title).toContain('database update (08)');
  });
});

describe('Line Hours tab — hold_until (workable ≠ arrival, see lib/linehours.ts workableTime)', () => {
  function mkPoItem(over: Record<string, unknown> & { id: string; name: string }) {
    return {
      type: 'PO',
      date: null,
      hours: { 1: 1 },
      priority: false,
      done: {},
      updatedAt: '2026-11-15T12:00:00.000Z',
      updatedBy: 'Jared',
      note: '',
      hold_until: null,
      hold_reason: null,
      ...over,
    };
  }

  it('setting an inline hold saves via updateLineHoursItemHold only (never upsert), and shows the "Held · until" tag', async () => {
    baseDbState.events = [{ id: 701, type: 'inbound', date: '2026-11-20', ship: 'EA 916 - 11AM' }];
    lineHoursResult = () =>
      Promise.resolve({
        items: [mkPoItem({ id: 'poHold1', name: 'EA 916', date: '2026-11-20T19:00:00.000Z', hours: { 1: 4 } })],
        people: ['Jared'],
      });
    await boot();
    switchToLineHours();
    const holdInput = $('tr.lhrow[data-id="poHold1"] [data-lh-field="hold_until"]') as HTMLInputElement;
    expect(holdInput).not.toBeNull();
    expect(holdInput.disabled).toBe(false);
    setVal(holdInput, '2026-11-25T09:00');
    expect(dbCalls.updateLineHoursItemHold).toHaveBeenCalledTimes(1);
    const [id, holdUntil, holdReason, updatedBy, updatedAt] = dbCalls.updateLineHoursItemHold.mock.calls[0];
    expect(id).toBe('poHold1');
    expect(holdUntil).toBeTruthy();
    expect(new Date(holdUntil).toISOString()).not.toBe('Invalid Date');
    expect(holdReason).toBeNull();
    expect(updatedBy).toBe('Jared');
    expect(updatedAt).toBeTruthy();
    expect(dbCalls.upsertLineHoursItem).not.toHaveBeenCalled();
    const tag = $('tr.lhrow[data-id="poHold1"] .lh-pill-hold')!;
    expect(tag).not.toBeNull();
    expect(tag.textContent).toContain('Held');
    expect(tag.textContent).toContain('until');
    expect(tag.classList.contains('lh-pill-hold-passed')).toBe(false);
    // The Confirmed/Tentative pill itself must be untouched by the hold.
    expect($('tr.lhrow[data-id="poHold1"] .lh-pill-conf')!.textContent).toBe('Confirmed');
  });

  it('a hold reason appears in the tag and is sent with the hold save', async () => {
    lineHoursResult = () =>
      Promise.resolve({
        items: [mkPoItem({ id: 'poHold2', name: 'EA 999', date: '2026-11-20T19:00:00.000Z', hours: { 1: 4 } })],
        people: ['Jared'],
      });
    await boot();
    switchToLineHours();
    setVal($('tr.lhrow[data-id="poHold2"] [data-lh-field="hold_until"]')!, '2026-11-25T09:00');
    setVal($('tr.lhrow[data-id="poHold2"] [data-lh-field="hold_reason"]')!, 'listings not live');
    const [, , holdReason] = dbCalls.updateLineHoursItemHold.mock.calls.at(-1)!;
    expect(holdReason).toBe('listings not live');
    expect($('tr.lhrow[data-id="poHold2"] .lh-pill-hold')!.textContent).toContain('listings not live');
  });

  it('the Workable label reflects the held time once a hold pushes it later than arrival', async () => {
    baseDbState.events = [{ id: 702, type: 'inbound', date: '2026-11-17', ship: 'EA 916 - 7AM' }];
    lineHoursResult = () =>
      Promise.resolve({
        items: [mkPoItem({ id: 'poHold3', name: 'EA 916', date: '2026-11-17T15:00:00.000Z', hours: { 1: 4 } })],
        people: ['Jared'],
      });
    await boot();
    switchToLineHours();
    const before = $('tr.lhrow[data-id="poHold3"] .lhw-ready')!.textContent;
    setVal($('tr.lhrow[data-id="poHold3"] [data-lh-field="hold_until"]')!, '2026-11-25T09:00');
    const after = $('tr.lhrow[data-id="poHold3"] .lhw-ready')!.textContent;
    expect(after).not.toBe(before);
    expect(after).toContain('11/25');
  });

  it('clearing a hold via the × button reverts the Workable label and removes the tag', async () => {
    lineHoursResult = () =>
      Promise.resolve({
        items: [
          mkPoItem({
            id: 'poHold4',
            name: 'EA 999',
            date: '2026-11-17T15:00:00.000Z',
            hours: { 1: 4 },
            hold_until: '2026-12-01T17:00:00.000Z',
            hold_reason: 'listings not live',
          }),
        ],
        people: ['Jared'],
      });
    await boot();
    switchToLineHours();
    expect($('tr.lhrow[data-id="poHold4"] .lh-pill-hold')).not.toBeNull();
    const clearBtn = $('tr.lhrow[data-id="poHold4"] [data-lh-holdclear]')!;
    click(clearBtn);
    expect(dbCalls.updateLineHoursItemHold).toHaveBeenCalledTimes(1);
    const [, holdUntil, holdReason] = dbCalls.updateLineHoursItemHold.mock.calls[0];
    expect(holdUntil).toBeNull();
    expect(holdReason).toBeNull();
    expect($('tr.lhrow[data-id="poHold4"] .lh-pill-hold')).toBeNull();
  });

  it('a hold whose date has already passed is shown greyed with "hold passed", but stays visible (never auto-cleared)', async () => {
    lineHoursResult = () =>
      Promise.resolve({
        items: [
          mkPoItem({
            id: 'poHold5',
            name: 'EA 999',
            date: '2026-11-10T15:00:00.000Z',
            hours: { 1: 4 },
            hold_until: '2026-11-12T15:00:00.000Z', // before the fake system time (2026-11-15)
            hold_reason: null,
          }),
        ],
        people: ['Jared'],
      });
    await boot();
    switchToLineHours();
    const tag = $('tr.lhrow[data-id="poHold5"] .lh-pill-hold')!;
    expect(tag).not.toBeNull();
    expect(tag.classList.contains('lh-pill-hold-passed')).toBe(true);
    expect(tag.textContent).toContain('hold passed');
  });

  it('when the hold columns are missing (rows lack the hold_until key), inline hold inputs are disabled with the migration hint', async () => {
    lineHoursResult = () =>
      Promise.resolve({
        items: [
          {
            id: 'poHoldNoCol',
            name: 'EA 916',
            type: 'PO',
            date: '2026-11-20T15:00:00.000Z',
            hours: { 1: 4 },
            priority: false,
            done: {},
            updatedAt: '2026-11-15T12:00:00.000Z',
            updatedBy: 'Jared',
            note: '',
            // no hold_until / hold_reason keys at all — simulates the column not existing yet.
          },
        ],
        people: ['Jared'],
      });
    await boot();
    switchToLineHours();
    const holdInput = $('tr.lhrow[data-id="poHoldNoCol"] [data-lh-field="hold_until"]') as HTMLInputElement;
    const reasonInput = $('tr.lhrow[data-id="poHoldNoCol"] [data-lh-field="hold_reason"]') as HTMLInputElement;
    expect(holdInput.disabled).toBe(true);
    expect(reasonInput.disabled).toBe(true);
    expect($('tr.lhrow[data-id="poHoldNoCol"] .lh-hold-hint')!.textContent).toContain('database update (09)');
  });

  it('the edit modal\'s hold fields reflect an existing hold, and saving sends the hold update via updateLineHoursItemHold', async () => {
    lineHoursResult = () =>
      Promise.resolve({
        items: [mkPoItem({ id: 'poHoldModal', name: 'SF 910', date: '2026-11-21T15:00:00.000Z', hours: { 1: 2 } })],
        people: ['Jared'],
      });
    await boot();
    switchToLineHours();
    const bar = $('[data-lh-line="1"] [data-lh-busy]')!;
    click(bar);
    click($('#lhPop [data-lh-edit="poHoldModal"]')!);
    expect($('#lhItemOverlay')!.classList.contains('on')).toBe(true);
    expect(($('#lhfHold') as HTMLInputElement).value).toBe('');
    expect(($('#lhfHold') as HTMLInputElement).disabled).toBe(false);
    setVal($('#lhfHold')!, '2026-11-28T10:00');
    setVal($('#lhfHoldReason')!, 'waiting on listings');
    expect($('#lhfWorkable')!.textContent).toMatch(/Workable (Fri 11\/2[89]|Sat 11\/29|Mon 11\/30)/);
    click($('#lhfSave')!);
    expect(dbCalls.updateLineHoursItemHold).toHaveBeenCalledTimes(1);
    const [id, holdUntil, holdReason] = dbCalls.updateLineHoursItemHold.mock.calls[0];
    expect(id).toBe('poHoldModal');
    expect(holdUntil).toBeTruthy();
    expect(holdReason).toBe('waiting on listings');
  });

  it('the edit modal\'s hold fields are disabled with a hint when the hold columns are missing', async () => {
    lineHoursResult = () =>
      Promise.resolve({
        items: [
          {
            id: 'poHoldModalNoCol',
            name: 'EA 916',
            type: 'PO',
            date: '2026-11-20T15:00:00.000Z',
            hours: { 1: 4 },
            priority: false,
            done: {},
            updatedAt: '2026-11-15T12:00:00.000Z',
            updatedBy: 'Jared',
            note: '',
          },
        ],
        people: ['Jared'],
      });
    await boot();
    switchToLineHours();
    const bar = $('[data-lh-line="1"] [data-lh-busy]')!;
    click(bar);
    click($('#lhPop [data-lh-edit="poHoldModalNoCol"]')!);
    expect(($('#lhfHold') as HTMLInputElement).disabled).toBe(true);
    expect(($('#lhfHoldReason') as HTMLInputElement).disabled).toBe(true);
    expect(($('#lhfHoldHint') as HTMLElement).style.display).toBe('');
    expect($('#lhfHoldHint')!.textContent).toContain('database update (09)');
  });
});

describe('calendar PO event date write-through to Line Hours incoming date (see lib/eventsync.ts)', () => {
  function mkPoItem(over: Record<string, unknown> & { id: string; name: string }) {
    return {
      type: 'PO',
      date: null,
      hours: { 1: 1 },
      priority: false,
      done: {},
      updatedAt: '2026-11-15T12:00:00.000Z',
      updatedBy: 'Jared',
      note: '',
      ...over,
    };
  }

  it('editing an inbound event\'s date through the form writes the new date through to its matching Line Hours item, touching only date/updated_by/updated_at', async () => {
    baseDbState.events = [
      { id: 701, type: 'inbound', date: '2026-11-18', ship: 'EA 916 - 11AM', po: '', l1: 0, l2: 0, l3: 0 },
    ];
    lineHoursResult = () =>
      Promise.resolve({
        items: [mkPoItem({ id: 'poE', name: 'EA 916', date: laTime(2026, 11, 10, 8, 0).toISOString(), hours: { 1: 4 }, po_status: null })],
        people: ['Jared'],
      });
    await boot();
    click($('.ev[data-ev="701"]')!);
    expect($('#evOverlay')!.classList.contains('on')).toBe(true);
    setVal($('#evDate')!, '2026-11-25');
    click($('#evSave')!);

    const call = dbCalls.updateLineHoursItemDate.mock.calls.find(c => c[0] === 'poE');
    expect(call).toBeTruthy();
    const [, date, updatedBy, updatedAt] = call!;
    expect(new Date(date as string).getTime()).toBe(laTime(2026, 11, 25, 11, 0).getTime());
    expect(updatedBy).toBe('Calendar');
    expect(typeof updatedAt).toBe('string');
    expect(dbCalls.upsertLineHoursItem).not.toHaveBeenCalled();

    expect($('#dbToast')!.style.display).not.toBe('none');
    expect($('#dbToast')!.textContent).toBe('Updated Line Hours: EA 916');
  });

  it('dragging an inbound event to a new day also writes through', async () => {
    baseDbState.events = [
      { id: 703, type: 'ib_tent', date: '2026-11-18', ship: 'SF 910', po: '', l1: 0, l2: 0, l3: 0 },
    ];
    lineHoursResult = () =>
      Promise.resolve({
        items: [mkPoItem({ id: 'poF', name: 'SF 910', date: laTime(2026, 11, 10, 9, 30).toISOString(), hours: { 2: 2 } })],
        people: ['Jared'],
      });
    await boot();
    const tile = $('.ev[data-ev="703"]')!;
    const dragStart = new Event('dragstart', { bubbles: true, cancelable: true });
    (dragStart as unknown as { dataTransfer: unknown }).dataTransfer = { effectAllowed: '', setData() {} };
    tile.dispatchEvent(dragStart);
    const targetCell = $('.cell[data-date="2026-11-26"]')!;
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    targetCell.dispatchEvent(drop);
    await Promise.resolve();

    const call = dbCalls.updateLineHoursItemDate.mock.calls.find(c => c[0] === 'poF');
    expect(call).toBeTruthy();
    const [, date, updatedBy] = call!;
    // ib_tent keeps the item's own time of day (9:30 AM) on the new day.
    expect(new Date(date as string).getTime()).toBe(laTime(2026, 11, 26, 9, 30).getTime());
    expect(updatedBy).toBe('Calendar');
    expect(dbCalls.upsertLineHoursItem).not.toHaveBeenCalled();
  });

  it('shows no mismatch pill right after a calendar write-through, but shows one once a human edits the item by hand', async () => {
    baseDbState.events = [
      { id: 704, type: 'inbound', date: '2026-11-18', ship: 'EA 920 - 9 AM', po: '', l1: 0, l2: 0, l3: 0 },
    ];
    lineHoursResult = () =>
      Promise.resolve({
        items: [mkPoItem({ id: 'poG', name: 'EA 920', date: laTime(2026, 11, 10, 9, 0).toISOString(), hours: { 1: 2 } })],
        people: ['Jared'],
      });
    await boot();
    click($('.ev[data-ev="704"]')!);
    setVal($('#evDate')!, '2026-11-27');
    click($('#evSave')!);
    switchToLineHours();
    expect($('tr.lhrow[data-id="poG"] .lh-pill-mismatch')).toBeNull();

    const dateInput = $('tr.lhrow[data-id="poG"] [data-lh-field="date"]') as HTMLInputElement;
    setVal(dateInput, '2026-12-01T09:00');
    expect($('tr.lhrow[data-id="poG"] .lh-pill-mismatch')!.textContent).toContain('11/27');
  });

  it('no calendar event matches -> nothing changes, no toast', async () => {
    baseDbState.events = [
      { id: 705, type: 'inbound', date: '2026-11-18', ship: 'EA 999 - 9 AM', po: '', l1: 0, l2: 0, l3: 0 },
    ];
    lineHoursResult = () =>
      Promise.resolve({
        items: [mkPoItem({ id: 'poH', name: 'EA 111', date: laTime(2026, 11, 10, 9, 0).toISOString(), hours: { 1: 2 } })],
        people: ['Jared'],
      });
    await boot();
    click($('.ev[data-ev="705"]')!);
    setVal($('#evDate')!, '2026-11-28');
    click($('#evSave')!);
    expect(dbCalls.upsertLineHoursItem).not.toHaveBeenCalled();
    expect($('#dbToast')).toBeNull();
  });

  it('labels the incoming date field "Incoming date & time" in the work list and the add/edit modal', async () => {
    lineHoursResult = () =>
      Promise.resolve({
        items: [mkPoItem({ id: 'poI', name: 'EA 921', date: laTime(2026, 11, 20, 9, 0).toISOString(), hours: { 1: 2 } })],
        people: ['Jared'],
      });
    await boot();
    switchToLineHours();
    const dateInput = $('tr.lhrow[data-id="poI"] [data-lh-field="date"]') as HTMLInputElement;
    expect(dateInput.title).toBe('Incoming date & time');
    expect($('tr.lhrow[data-id="poI"] .lhw-inc-label')!.textContent).toBe('Incoming');

    click($('#lhAddWorkBtn')!);
    expect($('#lhfDateLbl')!.textContent).toBe('Incoming date & time');
  });
});

describe('Line Hours tab — floor order, manual reorder, highlight (see supabase/11_lh_floor_order.sql)', () => {
  function mkCurrent(id: string, name: string, sortOrder: number) {
    return {
      id,
      name,
      type: 'Current',
      date: null,
      hours: { 1: 2 },
      priority: false,
      done: {},
      updatedAt: '2026-11-15T12:00:00.000Z',
      updatedBy: 'Jared',
      note: '',
      sortOrder,
    };
  }

  function seedThreeOnFloor() {
    return {
      // Deliberately out of sortOrder in array position, to prove rendering follows sortOrder
      // (see lhFloorOrder in lib/prototype.ts), not array order.
      items: [mkCurrent('c1', 'Plankton', 2), mkCurrent('c2', 'Patrick', 0), mkCurrent('c3', 'Mr Krabs', 1)],
      people: ['Jared'],
    };
  }

  const floorIds = () => $$('tr.lhrow.lhw-current').map((tr) => tr.dataset.id);

  it('renders "On the floor" rows in sortOrder, matching the order scheduleLane queues them on the board', async () => {
    lineHoursResult = () => Promise.resolve(seedThreeOnFloor());
    await boot();
    switchToLineHours();
    expect(floorIds()).toEqual(['c2', 'c3', 'c1']);
  });

  it('moving a row down with the ▼ button reorders the list and writes sort_order only, via setLineHoursItemOrder', async () => {
    lineHoursResult = () => Promise.resolve(seedThreeOnFloor());
    await boot();
    switchToLineHours();
    expect(floorIds()).toEqual(['c2', 'c3', 'c1']);
    click($('tr.lhrow[data-id="c2"] [data-lh-down]')!);
    expect(floorIds()).toEqual(['c3', 'c2', 'c1']);
    expect(dbCalls.setLineHoursItemOrder).toHaveBeenCalledTimes(1);
    expect(dbCalls.setLineHoursItemOrder).toHaveBeenCalledWith(['c3', 'c2', 'c1']);
    // Reorder never touches upsertLineHoursItem (a full-row write) — only the targeted order call.
    expect(dbCalls.upsertLineHoursItem).not.toHaveBeenCalled();
  });

  it('moving the top row up with the ▲ button is a no-op', async () => {
    lineHoursResult = () => Promise.resolve(seedThreeOnFloor());
    await boot();
    switchToLineHours();
    click($('tr.lhrow[data-id="c2"] [data-lh-up]')!);
    expect(floorIds()).toEqual(['c2', 'c3', 'c1']);
    expect(dbCalls.setLineHoursItemOrder).not.toHaveBeenCalled();
  });

  it('flipping an item to Current stamps it onto the end of the floor queue with a single targeted sort_order write', async () => {
    lineHoursResult = () =>
      Promise.resolve({
        items: [mkCurrent('cA', 'Plankton', 0), mkCurrent('cB', 'Patrick', 1), { ...mkCurrent('p1', 'SF 910', 0), type: 'PO' }],
        people: ['Jared'],
      });
    await boot();
    switchToLineHours();
    setVal($('tr.lhrow[data-id="p1"] [data-lh-field="type"]')!, 'Current');
    expect(dbCalls.updateLineHoursItemSortOrder).toHaveBeenCalledTimes(1);
    expect(dbCalls.updateLineHoursItemSortOrder).toHaveBeenCalledWith('p1', 2);
    expect(floorIds()).toEqual(['cA', 'cB', 'p1']);
  });

  it('clicking the highlight button on a work-list row toggles focus and clears on a second click', async () => {
    lineHoursResult = () => Promise.resolve(seedThreeOnFloor());
    await boot();
    switchToLineHours();
    const row = () => $('tr.lhrow[data-id="c3"]')!;
    expect(row().classList.contains('lh-row-active')).toBe(false);
    click(row().querySelector('[data-lh-focus-row]')!);
    expect(row().classList.contains('lh-row-active')).toBe(true);
    expect(($('#lhFocusBar') as HTMLElement).style.display).not.toBe('none');
    expect($('#lhFocusBar')!.textContent).toContain('Mr Krabs');
    click(row().querySelector('[data-lh-focus-row]')!);
    expect(row().classList.contains('lh-row-active')).toBe(false);
    expect(($('#lhFocusBar') as HTMLElement).style.display).toBe('none');
  });

  it('typing in a row\'s note field does not drag-reorder or toggle highlight', async () => {
    lineHoursResult = () => Promise.resolve(seedThreeOnFloor());
    await boot();
    switchToLineHours();
    const row = $('tr.lhrow[data-id="c2"]')!;
    setVal(row.querySelector('[data-lh-field="note"]')!, 'called vendor, confirmed');
    expect(row.classList.contains('lh-row-active')).toBe(false);
    expect(dbCalls.setLineHoursItemOrder).not.toHaveBeenCalled();
    expect(dbCalls.updateLineHoursItemSortOrder).not.toHaveBeenCalled();
    expect(floorIds()).toEqual(['c2', 'c3', 'c1']);
  });
});

describe('Line Hours tab — honest focus on rows with no board segments', () => {
  function seedUnscheduled() {
    return {
      items: [
        {
          id: 'sf910',
          name: 'SF 910',
          type: 'PO',
          date: null, // arrival unknown — scheduleLane excludes it entirely
          hours: { 3: 1 },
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

  it('◎ on a row with hours but no date shows why it never made the board, instead of a silent no-op', async () => {
    lineHoursResult = () => Promise.resolve(seedUnscheduled());
    await boot();
    switchToLineHours();
    const row = () => $('tr.lhrow[data-id="sf910"]')!;
    click(row().querySelector('[data-lh-focus-row]')!);
    const fb = $('#lhFocusBar') as HTMLElement;
    expect(fb.style.display).not.toBe('none');
    expect(fb.textContent).toContain('SF 910');
    expect(fb.textContent).toContain('not on the board');
    expect(fb.textContent).toContain('no arrival date entered');
    expect(fb.querySelector('.lh-focuschip-empty')).not.toBeNull();
    // No segment anywhere on the board is marked focused — there's nothing to highlight.
    expect($$('.lh-seg-on, .lhb.lh-seg-on').length).toBe(0);
    // Clicking again clears it like any other focus toggle (the row was re-rendered, so re-query it).
    click(row().querySelector('[data-lh-focus-row]')!);
    expect(($('#lhFocusBar') as HTMLElement).style.display).toBe('none');
  });

  it('a row that is actually scheduled still gets the normal "Focused" chip, not the empty-board message', async () => {
    lineHoursResult = () =>
      Promise.resolve({
        items: [
          {
            ...seedUnscheduled().items[0],
            id: 'sf910b',
            date: '2026-11-01T15:00:00.000Z',
          },
        ],
        people: ['Jared'],
      });
    await boot();
    switchToLineHours();
    const row = $('tr.lhrow[data-id="sf910b"]')!;
    click(row.querySelector('[data-lh-focus-row]')!);
    const fb = $('#lhFocusBar') as HTMLElement;
    expect(fb.style.display).not.toBe('none');
    expect(fb.textContent).toContain('Focused');
    expect(fb.textContent).not.toContain('not on the board');
    expect(fb.querySelector('.lh-focuschip-empty')).toBeNull();
  });
});

describe('Line Hours tab — Archive (supabase/13_lh_archive.sql)', () => {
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

  function archiveItem(over: Record<string, unknown> = {}) {
    return {
      archiveId: 1,
      itemId: 'it-old',
      name: 'Pearl',
      type: 'PO',
      date: null,
      hours: { 1: 2 },
      done: {},
      priority: false,
      note: 'Illy 923',
      poStatus: null,
      pos: ['923'],
      clearedAt: '2026-11-14T00:00:00.000Z',
      clearedBy: 'Jared',
      restoredAt: null,
      rowJson: { id: 'it-old', name: 'Pearl', type: 'PO', hours: { 1: 2 } },
      ...over,
    };
  }

  it('never fetches the archive on page load — 0 writes and 0 reads of it', async () => {
    lineHoursResult = () => Promise.resolve(seedState());
    await boot();
    switchToLineHours();
    expect(dbCalls.listLineHoursArchive).not.toHaveBeenCalled();
    expect(dbCalls.restoreLineHoursArchive).not.toHaveBeenCalled();
    // and no writes of any kind happened just from loading the tab
    expect(dbCalls.upsertLineHoursItem).not.toHaveBeenCalled();
    expect(dbCalls.deleteLineHoursItem).not.toHaveBeenCalled();
  });

  it('opening the Archive reads the list exactly once and renders it — still 0 writes', async () => {
    archiveListResult = [archiveItem()];
    lineHoursResult = () => Promise.resolve(seedState());
    await boot();
    switchToLineHours();
    expect(($('#lhArchivePanel') as HTMLElement).style.display).toBe('none');
    click($('#lhArchiveToggle')!);
    for (let i = 0; i < 5; i++) await Promise.resolve();
    expect(dbCalls.listLineHoursArchive).toHaveBeenCalledTimes(1);
    expect(($('#lhArchivePanel') as HTMLElement).style.display).not.toBe('none');
    expect($('#lhArchiveTbl')!.textContent).toContain('Pearl');
    expect($('#lhArchiveTbl')!.textContent).toContain('923');
    expect(dbCalls.upsertLineHoursItem).not.toHaveBeenCalled();
    expect(dbCalls.deleteLineHoursItem).not.toHaveBeenCalled();
  });

  it('the Archive button visibly shows open vs closed', async () => {
    archiveListResult = [archiveItem()];
    lineHoursResult = () => Promise.resolve(seedState());
    await boot();
    switchToLineHours();
    const b = $('#lhArchiveToggle') as HTMLButtonElement;
    expect(b.textContent).toBe('Archive ▾');
    expect(b.classList.contains('primary')).toBe(false);
    expect(b.getAttribute('aria-expanded')).toBe('false');
    click(b);
    for (let i = 0; i < 5; i++) await Promise.resolve();
    expect(b.textContent).toBe('Close archive ▴');
    expect(b.classList.contains('primary')).toBe(true);
    expect(b.getAttribute('aria-expanded')).toBe('true');
    click(b);
    expect(b.textContent).toBe('Archive ▾');
    expect(b.classList.contains('primary')).toBe(false);
    expect(($('#lhArchivePanel') as HTMLElement).style.display).toBe('none');
  });

  it('an empty archive shows an empty state, not an error', async () => {
    archiveListResult = [];
    lineHoursResult = () => Promise.resolve(seedState());
    await boot();
    switchToLineHours();
    click($('#lhArchiveToggle')!);
    for (let i = 0; i < 5; i++) await Promise.resolve();
    expect($('#lhArchiveTbl')!.textContent).toContain('Nothing archived yet.');
  });

  it('a failed archive fetch shows the empty state instead of crashing the tab', async () => {
    archiveListShouldReject = true;
    lineHoursResult = () => Promise.resolve(seedState());
    await boot();
    switchToLineHours();
    click($('#lhArchiveToggle')!);
    for (let i = 0; i < 5; i++) await Promise.resolve();
    expect(($('#lhArchivePanel') as HTMLElement).style.display).not.toBe('none');
    expect($('#lhArchiveTbl')!.textContent).toContain('Nothing archived yet.');
  });

  const searchFor = (q: string) => {
    const el = $('#lhArchiveSearch') as HTMLInputElement;
    el.value = q;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };

  it('search matches by name, note and PO number, and toggling the panel closed/open re-fetches', async () => {
    archiveListResult = [
      archiveItem({ archiveId: 1, name: 'Pearl', note: 'Illy 923', pos: ['923'] }),
      archiveItem({ archiveId: 2, name: 'Patrick', note: 'no POs here', pos: [] }),
    ];
    lineHoursResult = () => Promise.resolve(seedState());
    await boot();
    switchToLineHours();
    click($('#lhArchiveToggle')!);
    for (let i = 0; i < 5; i++) await Promise.resolve();
    expect($('#lhArchiveTbl')!.textContent).toContain('Pearl');
    expect($('#lhArchiveTbl')!.textContent).toContain('Patrick');

    searchFor('923');
    expect($('#lhArchiveTbl')!.textContent).toContain('Pearl');
    expect($('#lhArchiveTbl')!.textContent).not.toContain('Patrick');

    searchFor('no pos');
    expect($('#lhArchiveTbl')!.textContent).toContain('Patrick');
    expect($('#lhArchiveTbl')!.textContent).not.toContain('Pearl');

    searchFor('nothing matches this');
    expect($('#lhArchiveTbl')!.textContent).toContain('No matches.');

    // Close then reopen: fetches again (a fresh read, not a stale cached list).
    click($('#lhArchiveToggle')!);
    expect(($('#lhArchivePanel') as HTMLElement).style.display).toBe('none');
    click($('#lhArchiveToggle')!);
    for (let i = 0; i < 5; i++) await Promise.resolve();
    expect(dbCalls.listLineHoursArchive).toHaveBeenCalledTimes(2);
  });

  it('Restore calls restoreLineHoursArchive with the archive id, adds the row back to the work list, and marks it restored', async () => {
    archiveListResult = [archiveItem({ archiveId: 5, name: 'Squidward' })];
    archiveRestoreResult = () => ({
      id: 'it-old',
      name: 'Squidward',
      type: 'PO',
      date: null,
      hours: { 1: 2 },
      priority: false,
      done: {},
      updatedAt: '2026-11-15T12:00:00.000Z',
      updatedBy: undefined,
      note: 'Illy 923',
    });
    lineHoursResult = () => Promise.resolve(seedState());
    await boot();
    switchToLineHours();
    click($('#lhArchiveToggle')!);
    for (let i = 0; i < 5; i++) await Promise.resolve();
    expect($$('#lhItemsTbl [data-lh-field="name"]').map((i: any) => i.value)).not.toContain('Squidward');

    click($('#lhArchiveTbl [data-lh-archive-restore="5"]')!);
    for (let i = 0; i < 5; i++) await Promise.resolve();
    expect(dbCalls.restoreLineHoursArchive).toHaveBeenCalledWith(5);
    expect($$('#lhItemsTbl [data-lh-field="name"]').map((i: any) => i.value)).toContain('Squidward');
    // The archive row itself flips to showing "restored <date>" instead of a Restore button.
    expect($('#lhArchiveTbl')!.textContent).toContain('restored');
    expect($('#lhArchiveTbl [data-lh-archive-restore="5"]')).toBeNull();
  });

  it('Copy note copies the archived note to the clipboard', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    archiveListResult = [archiveItem({ archiveId: 9, note: 'called vendor, PO 941' })];
    lineHoursResult = () => Promise.resolve(seedState());
    await boot();
    switchToLineHours();
    click($('#lhArchiveToggle')!);
    for (let i = 0; i < 5; i++) await Promise.resolve();
    click($('#lhArchiveTbl [data-lh-archive-copy="9"]')!);
    expect(writeText).toHaveBeenCalledWith('called vendor, PO 941');
  });
});

describe('Line Hours tab — drag-select hour tiles + Sum bar (lib/lhselect.ts)', () => {
  function mkItem(over: Record<string, unknown> & { id: string; name: string; hours: Record<number, number> }) {
    return {
      type: 'PO',
      date: null,
      priority: false,
      done: {},
      updatedAt: '2026-11-15T12:00:00.000Z',
      updatedBy: 'Jared',
      note: '',
      ...over,
    };
  }

  // Illy 948/949/952 — the example in TASK.md: L1 3.3 + 5.1 + 3.0 = 11.4.
  function seedThreeIlly() {
    return {
      items: [
        mkItem({ id: 'illy948', name: 'Illy 948', hours: { 1: 3.3, 2: 42.1 } }),
        mkItem({ id: 'illy949', name: 'Illy 949', hours: { 1: 5.1 } }),
        mkItem({ id: 'illy952', name: 'Illy 952', hours: { 1: 3.0 } }),
      ],
      people: ['Jared'],
    };
  }

  const tile = (itemId: string, line: number) => $(`tr.lhrow[data-id="${itemId}"] td.lhw-h[data-lh-line="${line}"]`)!;
  const sumBar = () => $('#lhSumBar') as HTMLElement;

  function drag(cells: HTMLElement[]) {
    cells[0].dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    for (const c of cells.slice(1)) {
      c.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      c.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    }
    cells[cells.length - 1].dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  }

  it('dragging across L1 of 3 rows shows Sum: 11.4 h for 3.3/5.1/3.0', async () => {
    lineHoursResult = () => Promise.resolve(seedThreeIlly());
    await boot();
    switchToLineHours();
    expect(sumBar().style.display).toBe('none');
    drag([tile('illy948', 1), tile('illy949', 1), tile('illy952', 1)]);
    expect(sumBar().style.display).not.toBe('none');
    expect(sumBar().textContent).toBe('Sum: 11.4 h');
    expect(sumBar().textContent).not.toContain('Count');
    expect(sumBar().textContent).not.toContain('Avg');
    expect(tile('illy948', 1).classList.contains('lh-tile-sel')).toBe(true);
    expect(tile('illy949', 1).classList.contains('lh-tile-sel')).toBe(true);
    expect(tile('illy952', 1).classList.contains('lh-tile-sel')).toBe(true);
    const sumEl = sumBar().querySelector('.lh-sum-solo') as HTMLElement;
    expect(sumEl).toBeTruthy();
    expect(sumEl.style.getPropertyValue('--c')).toBe('var(--lh1)');
  });

  it('a drag that starts on the hours number itself selects all 3 tiles, the same as one starting on the padding', async () => {
    lineHoursResult = () => Promise.resolve(seedThreeIlly());
    await boot();
    switchToLineHours();
    const hrsInput = $('tr.lhrow[data-id="illy948"] [data-lh-hrs="1"]')! as HTMLInputElement;
    hrsInput.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, buttons: 1, clientX: 0, clientY: 0 }));
    expect(sumBar().style.display).toBe('none'); // pending start — nothing selected until the pointer leaves the tile
    tile('illy952', 1).dispatchEvent(new MouseEvent('mouseover', { bubbles: true, buttons: 1, clientX: 0, clientY: 50 }));
    tile('illy952', 1).dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 1, clientX: 0, clientY: 50 }));
    tile('illy952', 1).dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    expect(sumBar().textContent).toBe('Sum: 11.4 h');
    expect(tile('illy948', 1).classList.contains('lh-tile-sel')).toBe(true);
    expect(tile('illy949', 1).classList.contains('lh-tile-sel')).toBe(true);
    expect(tile('illy952', 1).classList.contains('lh-tile-sel')).toBe(true);
    for (const fn of Object.values(dbCalls)) expect(fn).not.toHaveBeenCalled();
  });

  it('a plain mousedown+mouseup on an hours input selects nothing, and typing into it still saves the same payload shape as before', async () => {
    lineHoursResult = () => Promise.resolve(seedThreeIlly());
    await boot();
    switchToLineHours();
    const hrsInput = $('tr.lhrow[data-id="illy948"] [data-lh-hrs="1"]')! as HTMLInputElement;
    hrsInput.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, buttons: 1 }));
    hrsInput.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    expect(sumBar().style.display).toBe('none');
    expect($$('.lh-tile-sel').length).toBe(0);
    setVal(hrsInput, '7');
    expect(dbCalls.upsertLineHoursItem).toHaveBeenCalledTimes(1);
    const [saved] = dbCalls.upsertLineHoursItem.mock.calls[0];
    expect(saved.hours[1]).toBe(7);
    expect(Object.keys(saved).sort()).toEqual(Object.keys(seedThreeIlly().items[0]).sort());
  });

  it('a Cmd/Ctrl-click on an hours input toggles that tile, same as the tile body', async () => {
    lineHoursResult = () => Promise.resolve(seedThreeIlly());
    await boot();
    switchToLineHours();
    const hrsInput = $('tr.lhrow[data-id="illy948"] [data-lh-hrs="1"]')! as HTMLInputElement;
    hrsInput.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, ctrlKey: true }));
    expect(tile('illy948', 1).classList.contains('lh-tile-sel')).toBe(true);
    expect(sumBar().textContent).toContain('Sum: 3.3 h');
    hrsInput.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, ctrlKey: true }));
    expect(tile('illy948', 1).classList.contains('lh-tile-sel')).toBe(false);
    expect(sumBar().style.display).toBe('none');
    for (const fn of Object.values(dbCalls)) expect(fn).not.toHaveBeenCalled();
  });

  it('a selection spanning several lines shows a per-line breakdown, color-coded by line', async () => {
    lineHoursResult = () => Promise.resolve(seedThreeIlly());
    await boot();
    switchToLineHours();
    drag([tile('illy948', 1), tile('illy948', 2)]); // one row, L1 + L2 — rectangle covers both lines
    expect(sumBar().textContent).toBe('Sum: 45.4 h · L1 3.3 · L2 42.1');
    expect(sumBar().textContent).not.toContain('Count');
    expect(sumBar().textContent).not.toContain('Avg');
    const parts = Array.from(sumBar().querySelectorAll('.lh-sum-ln')) as HTMLElement[];
    expect(parts.map((p) => p.textContent)).toEqual(['L1 3.3', 'L2 42.1']);
    expect(parts[0].style.getPropertyValue('--c')).toBe('var(--lh1)');
    expect(parts[1].style.getPropertyValue('--c')).toBe('var(--lh2)');
  });

  it('Cmd/Ctrl-click toggles a tile on and off', async () => {
    lineHoursResult = () => Promise.resolve(seedThreeIlly());
    await boot();
    switchToLineHours();
    const t = tile('illy948', 1);
    t.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, ctrlKey: true }));
    expect(t.classList.contains('lh-tile-sel')).toBe(true);
    expect(sumBar().textContent).toContain('Sum: 3.3 h');
    t.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, ctrlKey: true }));
    expect(t.classList.contains('lh-tile-sel')).toBe(false);
    expect(sumBar().style.display).toBe('none');
  });

  it('shift-click extends a rectangle from the anchor (last clicked tile)', async () => {
    lineHoursResult = () => Promise.resolve(seedThreeIlly());
    await boot();
    switchToLineHours();
    tile('illy948', 1).dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    tile('illy948', 1).dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    tile('illy952', 1).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, shiftKey: true }));
    expect(tile('illy948', 1).classList.contains('lh-tile-sel')).toBe(true);
    expect(tile('illy949', 1).classList.contains('lh-tile-sel')).toBe(true);
    expect(tile('illy952', 1).classList.contains('lh-tile-sel')).toBe(true);
    expect(sumBar().textContent).toContain('Sum: 11.4 h');
  });

  it('a selection including a done tile sums that tile\'s shown hours like any other', async () => {
    lineHoursResult = () =>
      Promise.resolve({
        items: [mkItem({ id: 'd1', name: 'EA 757', hours: { 1: 4, 2: 2 }, done: { 2: true } })],
        people: ['Jared'],
      });
    await boot();
    switchToLineHours();
    drag([tile('d1', 1), tile('d1', 2)]);
    expect(sumBar().textContent).toBe('Sum: 6.0 h · L1 4.0 · L2 2.0');
    expect(sumBar().textContent).not.toContain('Count');
    expect(sumBar().textContent).not.toContain('done not counted');
  });

  it('Esc clears the selection and hides the bar', async () => {
    lineHoursResult = () => Promise.resolve(seedThreeIlly());
    await boot();
    switchToLineHours();
    drag([tile('illy948', 1), tile('illy949', 1)]);
    expect(sumBar().style.display).not.toBe('none');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(sumBar().style.display).toBe('none');
    expect($$('.lh-tile-sel').length).toBe(0);
  });

  it('a mousedown outside the tiles and the Sum bar clears the selection', async () => {
    lineHoursResult = () => Promise.resolve(seedThreeIlly());
    await boot();
    switchToLineHours();
    drag([tile('illy948', 1), tile('illy949', 1)]);
    expect(sumBar().style.display).not.toBe('none');
    $('#lhWeekLabel')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(sumBar().style.display).toBe('none');
  });

  it('clicking the Done button still triggers the same db call as before and does not start a selection', async () => {
    lineHoursResult = () => Promise.resolve(seedThreeIlly());
    await boot();
    switchToLineHours();
    const doneBox = $('tr.lhrow[data-id="illy948"] [data-lh-done="1"]')!;
    check(doneBox, true);
    expect(dbCalls.upsertLineHoursItem).toHaveBeenCalledTimes(1);
    const [saved] = dbCalls.upsertLineHoursItem.mock.calls[0];
    expect(saved.done[1]).toBe(true);
    expect(sumBar().style.display).toBe('none');
    expect($(`tr.lhrow[data-id="illy948"] td.lhw-h[data-lh-line="1"]`)!.classList.contains('lh-tile-sel')).toBe(false);
  });

  it('typing in an input still works and does not start a selection', async () => {
    lineHoursResult = () => Promise.resolve(seedThreeIlly());
    await boot();
    switchToLineHours();
    const hrsInput = $('tr.lhrow[data-id="illy948"] [data-lh-hrs="1"]')! as HTMLInputElement;
    setVal(hrsInput, '7');
    expect(dbCalls.upsertLineHoursItem).toHaveBeenCalledTimes(1);
    const [saved] = dbCalls.upsertLineHoursItem.mock.calls[0];
    expect(saved.hours[1]).toBe(7);
    expect(sumBar().style.display).toBe('none');
  });

  it('the selection survives a re-render', async () => {
    lineHoursResult = () => Promise.resolve(seedThreeIlly());
    await boot();
    switchToLineHours();
    drag([tile('illy948', 1), tile('illy949', 1)]);
    expect(sumBar().textContent).toContain('Sum: 8.4 h');
    // Any inline edit re-renders the whole table (renderLineHoursItems rebuilds innerHTML).
    setVal($('tr.lhrow[data-id="illy952"] [data-lh-field="note"]')!, 'note edit triggers a re-render');
    expect(tile('illy948', 1).classList.contains('lh-tile-sel')).toBe(true);
    expect(tile('illy949', 1).classList.contains('lh-tile-sel')).toBe(true);
    expect(sumBar().textContent).toContain('Sum: 8.4 h');
  });

  it('a selected tile dropped by a re-render (e.g. deleted) is pruned without warning, hiding the bar once nothing remains', async () => {
    lineHoursResult = () => Promise.resolve(seedThreeIlly());
    await boot();
    switchToLineHours();
    drag([tile('illy948', 1)]);
    expect(sumBar().style.display).not.toBe('none');
    const spy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const warnSpy = vi.spyOn(console, 'warn');
    click($('tr.lhrow[data-id="illy948"] [data-lh-delete]')!);
    expect(sumBar().style.display).toBe('none');
    expect(warnSpy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('across the whole selection flow, no db write function is called', async () => {
    lineHoursResult = () => Promise.resolve(seedThreeIlly());
    await boot();
    switchToLineHours();
    drag([tile('illy948', 1), tile('illy949', 1), tile('illy952', 1)]);
    tile('illy948', 1).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, ctrlKey: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    for (const fn of Object.values(dbCalls)) expect(fn).not.toHaveBeenCalled();
  });
});
