import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { PROTOTYPE_BODY_HTML } from '../lib/prototype-body';

// End-to-end-ish: boots the real prototype into jsdom with the Supabase layer stubbed,
// then drives it the way a user would. This is what covers the acceptance criteria —
// the pure helpers are tested in tentpole.test.ts.

const dbCalls = {
  upsertEvent: vi.fn(),
  deleteEvent: vi.fn(),
  setShowHoursTracker: vi.fn(),
};

let initialState: Record<string, unknown>;

vi.mock('../lib/db', () => ({
  loadAll: () => Promise.resolve(initialState),
  upsertEvent: (...a: unknown[]) => {
    dbCalls.upsertEvent(...a);
    return Promise.resolve();
  },
  deleteEvent: (...a: unknown[]) => {
    dbCalls.deleteEvent(...a);
    return Promise.resolve();
  },
  setShowHoursTracker: (...a: unknown[]) => {
    dbCalls.setShowHoursTracker(...a);
    return Promise.resolve();
  },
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
}));

// Factories, not shared literals: the edit flow mutates the event object in place,
// which would otherwise leak into the next test.
const BLACK_FRIDAY = () => ({
  id: 900,
  type: 'tentpole',
  isTentPole: true,
  ship: 'Black Friday',
  date: '2026-11-28',
  endDate: '2026-12-01',
  cutoffDate: '2026-11-20',
});
const CYBER_WEEK = () => ({
  id: 901,
  type: 'tentpole',
  isTentPole: true,
  ship: 'Cyber Week',
  date: '2026-11-30',
  endDate: '2026-12-04',
  cutoffDate: null,
});

function baseState(over: Record<string, unknown> = {}) {
  return {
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
    ...over,
  };
}

/** Boot a fresh copy of the prototype against `state` and wait for its async boot. */
async function boot(state: Record<string, unknown>) {
  initialState = state;
  document.body.innerHTML = PROTOTYPE_BODY_HTML;
  vi.resetModules();
  const { initApp } = await import('../lib/prototype');
  initApp();
  // The boot sequence is `await loadPersisted()` then render — a few microtask turns.
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const $$ = (s: string) => Array.from(document.querySelectorAll(s)) as HTMLElement[];
const cell = (date: string) => $(`.cell[data-date="${date}"]`);
const stripsOn = (date: string) =>
  Array.from(cell(date)!.querySelectorAll('.tp-strip')) as HTMLElement[];
const click = (el: Element) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
const setVal = (sel: string, v: string) => {
  const el = $(sel) as HTMLInputElement | HTMLSelectElement;
  el.value = v;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-15T12:00:00Z'));
  dbCalls.upsertEvent.mockClear();
  dbCalls.deleteEvent.mockClear();
  dbCalls.setShowHoursTracker.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('sanity: the runner is on UTC', () => {
  it('local midnight and the ISO day agree', () => {
    expect(new Date(2026, 10, 15).toISOString().slice(0, 10)).toBe('2026-11-15');
  });
});

describe('shared show-hours-tracker toggle', () => {
  it('a fresh load with the default state shows the calendar only', async () => {
    await boot(baseState());
    expect($('#app')!.classList.contains('hours-off')).toBe(true);
    expect(($('#hoursToggleCk') as HTMLInputElement).checked).toBe(false);
    expect($('#panel-cal')!.classList.contains('on')).toBe(true);
  });

  it('boots with the panels revealed when the shared value is already true', async () => {
    await boot(baseState({ showHoursTracker: true }));
    expect($('#app')!.classList.contains('hours-off')).toBe(false);
    expect(($('#hoursToggleCk') as HTMLInputElement).checked).toBe(true);
  });

  it('flipping the toggle reveals the panels immediately and persists the shared value', async () => {
    await boot(baseState());
    const ck = $('#hoursToggleCk') as HTMLInputElement;
    ck.checked = true;
    ck.dispatchEvent(new Event('change'));
    expect($('#app')!.classList.contains('hours-off')).toBe(false);
    expect(dbCalls.setShowHoursTracker).toHaveBeenCalledWith(true);

    ck.checked = false;
    ck.dispatchEvent(new Event('change'));
    expect($('#app')!.classList.contains('hours-off')).toBe(true);
    expect(dbCalls.setShowHoursTracker).toHaveBeenLastCalledWith(false);
  });

  it('turning it off while an ops tab is open drops you back to the calendar', async () => {
    await boot(baseState({ showHoursTracker: true }));
    click($('#tabs button[data-tab="posted"]')!);
    expect($('#panel-posted')!.classList.contains('on')).toBe(true);

    const ck = $('#hoursToggleCk') as HTMLInputElement;
    ck.checked = false;
    ck.dispatchEvent(new Event('change'));
    expect($('#panel-cal')!.classList.contains('on')).toBe(true);
    expect($('#panel-posted')!.classList.contains('on')).toBe(false);
  });

  it('the ops tabs are inert while the tracker is hidden', async () => {
    await boot(baseState());
    click($('#tabs button[data-tab="inbound"]')!);
    expect($('#panel-cal')!.classList.contains('on')).toBe(true);
  });

  it('the admin/viewer toggle still works and does not disturb the tracker', async () => {
    await boot(baseState({ showHoursTracker: true }));
    click($('#roleToggle button[data-role="viewer"]')!);
    expect($('#app')!.classList.contains('admin')).toBe(false);
    expect($('#app')!.classList.contains('hours-off')).toBe(false);
    click($('#roleToggle button[data-role="admin"]')!);
    expect($('#app')!.classList.contains('admin')).toBe(true);
  });
});

describe('tent poles on the calendar', () => {
  it('renders a named strip on every day in range, and nowhere else', async () => {
    await boot(baseState({ events: [BLACK_FRIDAY()] }));
    ['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01'].forEach((d) => {
      const strips = stripsOn(d);
      expect(strips).toHaveLength(1);
      expect(strips[0].textContent).toContain('Black Friday');
    });
    expect(stripsOn('2026-11-27')).toHaveLength(0);
    expect(stripsOn('2026-12-02')).toHaveLength(0);
  });

  it('puts the strip at the top of the cell, above the day number', async () => {
    await boot(baseState({ events: [BLACK_FRIDAY()] }));
    const kids = Array.from(cell('2026-11-28')!.children);
    expect(kids[0].className).toBe('tp-strips');
    expect(kids[1].className).toBe('dnum');
  });

  it('shows the cut-off badge with the right day count, on the cut-off day only', async () => {
    await boot(baseState({ events: [BLACK_FRIDAY()] }));
    const badge = cell('2026-11-20')!.querySelector('.tp-cutoff')!;
    expect(badge.textContent).toBe('Cutoff — 8 days out');
    expect($$('.tp-cutoff')).toHaveLength(1);
  });

  it('two overlapping tent poles stack, in different colors', async () => {
    await boot(baseState({ events: [BLACK_FRIDAY(), CYBER_WEEK()] }));
    const strips = stripsOn('2026-11-30'); // in both ranges
    expect(strips).toHaveLength(2);
    expect(strips.map((s) => s.textContent!.replace('◈ ', ''))).toEqual([
      'Black Friday',
      'Cyber Week',
    ]);
    const colorOf = (el: HTMLElement) => el.className.match(/tp-c\d/)![0];
    expect(colorOf(strips[0])).not.toBe(colorOf(strips[1]));
  });

  it('keeps one color per tent pole across all of its days', async () => {
    await boot(baseState({ events: [BLACK_FRIDAY(), CYBER_WEEK()] }));
    const cyber = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'].map(
      (d) => stripsOn(d).find((s) => s.textContent!.includes('Cyber Week'))!.className.match(/tp-c\d/)![0],
    );
    expect(new Set(cyber).size).toBe(1);
  });

  it('does not also draw the tent pole as an ordinary event tile', async () => {
    await boot(baseState({ events: [BLACK_FRIDAY()] }));
    expect($$('.ev[data-ev="900"]')).toHaveLength(0);
  });

  it('leaves ordinary events rendering as before', async () => {
    const inbound = { id: 1, type: 'inbound', ship: 'Mantis', po: 'EA 763', date: '2026-11-28', l1: 4 };
    await boot(baseState({ events: [BLACK_FRIDAY(), inbound] }));
    const tile = cell('2026-11-28')!.querySelector('.ev.inbound')!;
    expect(tile.textContent).toContain('EA 763');
    expect(stripsOn('2026-11-28')).toHaveLength(1);
  });

  it('the Tent Pole filter chip hides and restores the strips', async () => {
    await boot(baseState({ events: [BLACK_FRIDAY()] }));
    click($('#calFilters [data-fcat="tentpole"]')!);
    expect($$('.tp-strip')).toHaveLength(0);
    expect($$('.tp-cutoff')).toHaveLength(0);
    click($('#calFilters [data-fcat="tentpole"]')!);
    expect($$('.tp-strip')).toHaveLength(4);
  });
});

describe('tent pole detail card', () => {
  it('clicking a strip opens the card with the range, cut-off and status', async () => {
    await boot(baseState({ events: [BLACK_FRIDAY()] }));
    click(stripsOn('2026-11-29')[0]);
    expect($('#evViewOverlay')!.classList.contains('on')).toBe(true);
    expect($('#evViewTitle')!.textContent).toBe('Black Friday');
    const body = $('#evViewBody')!.textContent!;
    expect(body).toContain('Tent Pole');
    expect(body).toContain('November 28, 2026'); // start
    expect(body).toContain('December 1, 2026'); // end
    expect(body).toContain('November 20, 2026'); // cut-off
    expect(body).toContain('Cutoff — 8 days out');
    expect(body).toContain('Starts in 13 days'); // "today" is 2026-11-15
  });

  it('clicking the cut-off badge opens the same card', async () => {
    await boot(baseState({ events: [BLACK_FRIDAY()] }));
    click(cell('2026-11-20')!.querySelector('.tp-cutoff')!);
    expect($('#evViewTitle')!.textContent).toBe('Black Friday');
  });

  it('reports in-progress and ended states', async () => {
    vi.setSystemTime(new Date('2026-11-30T12:00:00Z'));
    await boot(baseState({ events: [BLACK_FRIDAY()] }));
    click(stripsOn('2026-11-30')[0]);
    expect($('#evViewBody')!.textContent).toContain('In progress: day 3 of 4');

    vi.setSystemTime(new Date('2026-12-05T12:00:00Z'));
    await boot(baseState({ events: [BLACK_FRIDAY()] }));
    click(cell('2026-12-01')!.querySelector('.tp-strip')!);
    expect($('#evViewBody')!.textContent).toContain('Ended 4 days ago');
  });

  it('offers Edit to admins and hides it from viewers', async () => {
    await boot(baseState({ events: [BLACK_FRIDAY()] }));
    click(stripsOn('2026-11-28')[0]);
    expect($('#evViewEdit')!.style.display).toBe('block');

    click($('#evViewClose')!);
    click($('#roleToggle button[data-role="viewer"]')!);
    click(stripsOn('2026-11-28')[0]);
    expect($('#evViewEdit')!.style.display).toBe('none');
  });
});

describe('creating, editing and deleting a tent pole', () => {
  async function openAddDialogAsTentPole() {
    click($('#addEventBtn')!);
    setVal('#evType', 'tentpole');
  }

  it('reveals the three date fields and relabels the name field', async () => {
    await boot(baseState());
    await openAddDialogAsTentPole();
    expect(($('.tp-fields') as HTMLElement).style.display).toBe('block');
    expect(($('.ib-fields') as HTMLElement).style.display).toBe('none');
    expect(($('.ob-fields') as HTMLElement).style.display).toBe('none');
    expect($('#evDateLbl')!.textContent).toBe('Start date');
    expect($('#evShipLbl')!.textContent).toBe('Tent pole name');
  });

  it('saves a tent pole and paints it across the range', async () => {
    await boot(baseState());
    await openAddDialogAsTentPole();
    ($('#evShip') as HTMLInputElement).value = 'Prime Day';
    setVal('#evDate', '2026-11-10');
    setVal('#evEndDate', '2026-11-12');
    setVal('#evCutoffDate', '2026-11-03');
    click($('#evSave')!);

    expect($('#evOverlay')!.classList.contains('on')).toBe(false);
    expect(dbCalls.upsertEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'tentpole',
        isTentPole: true,
        date: '2026-11-10',
        endDate: '2026-11-12',
        cutoffDate: '2026-11-03',
        ship: 'Prime Day',
      }),
    );
    ['2026-11-10', '2026-11-11', '2026-11-12'].forEach((d) =>
      expect(stripsOn(d)[0].textContent).toContain('Prime Day'),
    );
    expect(cell('2026-11-03')!.querySelector('.tp-cutoff')!.textContent).toBe('Cutoff — 7 days out');
  });

  it('blocks a save when the end date precedes the start date, and shows why', async () => {
    await boot(baseState());
    await openAddDialogAsTentPole();
    ($('#evShip') as HTMLInputElement).value = 'Bad Range';
    setVal('#evDate', '2026-11-10');
    setVal('#evEndDate', '2026-11-09');
    click($('#evSave')!);

    expect($('#evOverlay')!.classList.contains('on')).toBe(true); // still open
    expect(dbCalls.upsertEvent).not.toHaveBeenCalled();
    expect($('#evTpMsg')!.style.display).toBe('block');
    expect($('#evTpMsg')!.textContent).toContain('End date must be on or after the start date.');
  });

  it('warns but still saves when the cut-off lands after the start', async () => {
    await boot(baseState());
    await openAddDialogAsTentPole();
    ($('#evShip') as HTMLInputElement).value = 'Late Cutoff';
    setVal('#evDate', '2026-11-10');
    setVal('#evEndDate', '2026-11-12');
    setVal('#evCutoffDate', '2026-11-11');
    expect($('#evTpMsg')!.textContent).toContain('after the start date');

    click($('#evSave')!);
    expect($('#evOverlay')!.classList.contains('on')).toBe(false);
    expect(dbCalls.upsertEvent).toHaveBeenCalled();
    expect(stripsOn('2026-11-10')[0].textContent).toContain('Late Cutoff');
  });

  it('an admin can edit the name and all three dates from the detail card', async () => {
    await boot(baseState({ events: [BLACK_FRIDAY()] }));
    click(stripsOn('2026-11-28')[0]);
    click($('#evViewEdit')!);

    expect($('#evOverlay')!.classList.contains('on')).toBe(true);
    expect(($('#evType') as HTMLSelectElement).value).toBe('tentpole');
    expect(($('#evDate') as HTMLInputElement).value).toBe('2026-11-28');
    expect(($('#evEndDate') as HTMLInputElement).value).toBe('2026-12-01');
    expect(($('#evCutoffDate') as HTMLInputElement).value).toBe('2026-11-20');

    ($('#evShip') as HTMLInputElement).value = 'Black Friday Week';
    setVal('#evEndDate', '2026-12-03');
    setVal('#evCutoffDate', '2026-11-18');
    click($('#evSave')!);

    expect(stripsOn('2026-12-03')[0].textContent).toContain('Black Friday Week');
    expect(cell('2026-11-18')!.querySelector('.tp-cutoff')!.textContent).toBe(
      'Cutoff — 10 days out',
    );
    expect(cell('2026-11-20')!.querySelector('.tp-cutoff')).toBeNull();
  });

  it('deleting a tent pole clears it from every covered day at once', async () => {
    await boot(baseState({ events: [BLACK_FRIDAY()] }));
    expect($$('.tp-strip')).toHaveLength(4);

    click(stripsOn('2026-11-28')[0]);
    click($('#evViewEdit')!);
    click($('#evDelete')!);

    expect(dbCalls.deleteEvent).toHaveBeenCalledWith(900);
    expect($$('.tp-strip')).toHaveLength(0);
    expect($$('.tp-cutoff')).toHaveLength(0);
  });

  it('switching a tent pole to an ordinary category clears its range', async () => {
    await boot(baseState({ events: [BLACK_FRIDAY()] }));
    click(stripsOn('2026-11-28')[0]);
    click($('#evViewEdit')!);
    setVal('#evType', 'inbound');
    click($('#evSave')!);

    expect(dbCalls.upsertEvent).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'inbound', isTentPole: false, endDate: null, cutoffDate: null }),
    );
    expect($$('.tp-strip')).toHaveLength(0);
    expect($$('.ev[data-ev="900"]').length).toBeGreaterThan(0);
  });
});

describe('bid marker: page load must not write', () => {
  // 65 pallets available (two completed, unshipped, uncommitted ARCs), nothing building —
  // over the 60-pallet bid threshold, so the "Submit Bid Package" auto-marker is due TODAY
  // (see computeBidProjection's "65 available, nothing building" case in bid-marker.test.ts).
  const overThresholdState = (events: unknown[]) =>
    baseState({
      events,
      completed: [{ ship: 'Alpha', arc: '1' }, { ship: 'Beta', arc: '2' }],
      arcPallets: { 'Alpha|1': 35, 'Beta|2': 30 },
    });

  it('does not re-send the marker on a normal load when it is already in sync', async () => {
    // The DB already has today's marker persisted (e.g. written by a previous session).
    await boot(overThresholdState([
      { id: -1, type: 'ob_tent', date: '2026-11-15', ship: 'Submit Bid Package', _bid: true },
    ]));
    expect(dbCalls.upsertEvent).not.toHaveBeenCalled();
    expect(dbCalls.deleteEvent).not.toHaveBeenCalled();
  });

  it('still creates the marker once when the DB genuinely has none yet', async () => {
    // Sanity check that the fix above doesn't disable the feature entirely: when the data
    // really does call for a marker that doesn't exist yet, a write is still expected.
    await boot(overThresholdState([]));
    expect(dbCalls.upsertEvent).toHaveBeenCalledWith(
      expect.objectContaining({ id: -1, date: '2026-11-15', ship: 'Submit Bid Package' }),
    );
  });

  it('does not write anything on a normal quiet load (no bid condition at all)', async () => {
    await boot(baseState());
    expect(dbCalls.upsertEvent).not.toHaveBeenCalled();
    expect(dbCalls.deleteEvent).not.toHaveBeenCalled();
  });
});
