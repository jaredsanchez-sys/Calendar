import { describe, it, expect } from 'vitest';
import {
  addWorkingMinutes,
  readyTime,
  scheduleLane,
  remainingHours,
  lineSummary,
  isStale,
  workingMinutesElapsed,
  laTime,
  type LineHoursItem,
} from '../lib/linehours';

// Anchor: Jan 5 2026 is a Monday (same anchor used in tests/schedule.test.ts).
// All fixtures go through laTime(), which resolves to the real instant for a
// given Los Angeles wall-clock moment — the only correct way to build a test
// Date here, since vitest.config.ts pins the runner's own TZ to UTC and
// TASK.md's addendum requires every computation to be pinned to
// America/Los_Angeles regardless of that runtime timezone.

function mkItem(over: Partial<LineHoursItem> & { id: string }): LineHoursItem {
  return {
    id: over.id,
    name: over.name ?? over.id,
    type: over.type ?? 'PO',
    date: over.date ?? null,
    hours: over.hours ?? { 1: 1 },
    priority: over.priority ?? false,
    done: over.done ?? {},
    updatedAt: over.updatedAt ?? new Date(0).toISOString(),
    updatedBy: over.updatedBy,
    note: over.note,
  };
}

describe('readyTime — worked examples from spec §5', () => {
  it('PO Thu 7:00 → workable Fri 8:00 AM', () => {
    const arrival = laTime(2026, 1, 8, 7, 0); // Thursday
    const ready = readyTime({ type: 'PO', date: arrival.toISOString() }, arrival);
    expect(ready.getTime()).toBe(laTime(2026, 1, 9, 8, 0).getTime());
  });

  it('Scrape Tue 7:00 → workable Tue 10:10 AM', () => {
    const start = laTime(2026, 1, 6, 7, 0); // Tuesday
    const ready = readyTime({ type: 'Scrape', date: start.toISOString() }, start);
    expect(ready.getTime()).toBe(laTime(2026, 1, 6, 10, 10).getTime());
  });

  it('PO Fri 9:00 → workable Mon 1:00 PM', () => {
    const arrival = laTime(2026, 1, 9, 9, 0); // Friday
    const ready = readyTime({ type: 'PO', date: arrival.toISOString() }, arrival);
    expect(ready.getTime()).toBe(laTime(2026, 1, 12, 13, 0).getTime()); // Monday
  });

  it('PO Thu 5:00 PM (after hours) → buffer starts Fri 7:00', () => {
    const afterHours = laTime(2026, 1, 8, 17, 0); // Thursday, 1h after the 4:00 PM shift end
    const result = addWorkingMinutes(afterHours, 60); // the next shift starts Fri 7:00; +1h = Fri 8:00
    expect(result.getTime()).toBe(laTime(2026, 1, 9, 8, 0).getTime());
  });
});

describe('addWorkingMinutes — intermediate buffers (sanity-check the day-walk)', () => {
  it('example 1 buffers land on received 1:50 PM and uploaded exactly at shift end 4:00 PM', () => {
    const arrival = laTime(2026, 1, 8, 7, 0); // Thursday
    const received = addWorkingMinutes(arrival, 6 * 60);
    expect(received.getTime()).toBe(laTime(2026, 1, 8, 13, 50).getTime());
    const uploaded = addWorkingMinutes(received, 2 * 60);
    expect(uploaded.getTime()).toBe(laTime(2026, 1, 8, 16, 0).getTime());
  });

  it('example 3 buffers land on received Mon 9:20 and uploaded Mon 11:30 (exactly at lunch)', () => {
    const arrival = laTime(2026, 1, 9, 9, 0); // Friday
    const received = addWorkingMinutes(arrival, 6 * 60);
    expect(received.getTime()).toBe(laTime(2026, 1, 12, 9, 20).getTime());
    const uploaded = addWorkingMinutes(received, 2 * 60);
    expect(uploaded.getTime()).toBe(laTime(2026, 1, 12, 11, 30).getTime());
  });

  it('Friday short day: work spilling past 1:30 PM rolls to Monday 7:00', () => {
    const start = laTime(2026, 1, 9, 13, 0); // Friday 1:00 PM — 30 min left before the 1:30 close
    const result = addWorkingMinutes(start, 60); // 30 min Friday + 30 min Monday
    expect(result.getTime()).toBe(laTime(2026, 1, 12, 7, 30).getTime());
  });

  it('weekend skip: no working minutes elapse between Friday close and Monday open', () => {
    const fri = laTime(2026, 1, 9, 13, 30);
    const mon = laTime(2026, 1, 12, 7, 0);
    expect(workingMinutesElapsed(fri, mon)).toBe(0);
  });
});

describe('scheduleLane', () => {
  it('first-ready ordering: the earlier-ready incoming item is worked first', () => {
    const now = laTime(2026, 1, 5, 7, 0); // Monday 7:00
    const early = mkItem({
      id: 'early',
      type: 'Scrape',
      date: laTime(2025, 12, 31, 7, 0).toISOString(), // ready Wed 10:10 AM
      hours: { 1: 1 },
    });
    const later = mkItem({
      id: 'later',
      type: 'Scrape',
      date: laTime(2025, 12, 31, 10, 0).toISOString(), // ready Wed 1:40 PM
      hours: { 1: 1 },
    });
    // Table order is deliberately reversed — ordering must come from ready time, not array position.
    const work = scheduleLane([later, early], 1, now).filter((s) => s.kind === 'work');
    expect(work.map((s) => s.itemId)).toEqual(['early', 'later']);
  });

  it('priority breaks a tie among ready items but never interrupts work already started', () => {
    const now = laTime(2026, 1, 5, 7, 0); // Monday 7:00
    const current = mkItem({
      id: 'current',
      type: 'Current',
      hours: { 1: 2 },
      updatedAt: now.toISOString(), // just started, full 2h remaining
    });
    const nonPriority = mkItem({
      id: 'nonPriority',
      type: 'Scrape',
      date: laTime(2025, 12, 31, 7, 0).toISOString(), // ready Wed 10:10 AM — ready first
      hours: { 1: 1 },
      priority: false,
    });
    const priority = mkItem({
      id: 'priority',
      type: 'Scrape',
      date: laTime(2026, 1, 2, 7, 0).toISOString(), // ready Fri 10:10 AM — ready later, but still before the line frees
      hours: { 1: 1 },
      priority: true,
    });
    const segs = scheduleLane([current, nonPriority, priority], 1, now);
    const work = segs.filter((s) => s.kind === 'work');

    // The already-running current job is untouched: starts now, runs its full 2h.
    expect(work[0].itemId).toBe('current');
    expect(work[0].start.getTime()).toBe(now.getTime());
    expect(work[0].end.getTime()).toBe(laTime(2026, 1, 5, 9, 10).getTime());

    // Once the line frees, the priority item jumps ahead despite being ready later.
    expect(work[1].itemId).toBe('priority');
    expect(work[2].itemId).toBe('nonPriority');
  });

  it('a line free with nothing ready yet produces a GAP up to the next ready item', () => {
    const now = laTime(2026, 1, 5, 7, 0); // Monday 7:00
    const late = mkItem({
      id: 'late',
      type: 'PO',
      date: laTime(2026, 1, 8, 17, 0).toISOString(), // Thursday after hours — ready Fri 8:00 AM
      hours: { 1: 3 },
    });
    const segs = scheduleLane([late], 1, now);
    expect(segs[0].kind).toBe('gap');
    expect(segs[0].start.getTime()).toBe(now.getTime());
    expect(segs[0].end.getTime()).toBe(readyTime(late, now).getTime());
    expect(segs[1].kind).toBe('work');
    expect(segs[1].itemId).toBe('late');
  });

  it('per-line Done removes an item from that line only', () => {
    const now = laTime(2026, 1, 5, 7, 0); // Monday 7:00
    const item = mkItem({
      id: 'd1',
      type: 'PO',
      date: laTime(2026, 1, 1, 7, 0).toISOString(), // ready Fri 8:00 AM — well before now
      hours: { 1: 2, 2: 2 },
      done: { 1: true },
    });
    expect(scheduleLane([item], 1, now).some((s) => s.itemId === 'd1')).toBe(false);
    expect(scheduleLane([item], 2, now).some((s) => s.itemId === 'd1')).toBe(true);
  });

  it('an exhausted, unconfirmed Current segment runs only from run-out to now, then frees the line', () => {
    const now = laTime(2026, 1, 5, 12, 0); // Monday noon
    const current = mkItem({
      id: 'c1',
      type: 'Current',
      hours: { 1: 1 }, // 1h, typed at 7:00 — long since burned through by noon
      updatedAt: laTime(2026, 1, 5, 7, 0).toISOString(),
    });
    const incoming = mkItem({
      id: 'next',
      type: 'PO',
      date: laTime(2026, 1, 1, 7, 0).toISOString(), // ready well before now
      hours: { 1: 1 },
    });
    const segs = scheduleLane([current, incoming], 1, now);
    expect(segs[0].kind).toBe('unconfirmed');
    expect(segs[0].itemId).toBe('c1');
    expect(segs[0].end.getTime()).toBe(now.getTime()); // never projected past now
    // Nothing queued behind it is pushed out — it starts right at now.
    expect(segs[1].kind).toBe('work');
    expect(segs[1].itemId).toBe('next');
    expect(segs[1].start.getTime()).toBe(now.getTime());
  });
});

describe('remainingHours — burn-down', () => {
  it('not confirmed burn-down: 12h typed at 7:00 leaves exactly 6h at 2:00 PM', () => {
    // Spec's illustrative "~5.8h" assumes all four M-Th breaks (60 min total)
    // are already behind us by 2:00 PM. But the 1:50-2:00 PM break ends
    // exactly AT 2:00 PM, so by the same break-skipping rules as
    // calcFinish/advanceWithinDay, only 6h of work (not 6h10m) has actually
    // elapsed by then — leaving exactly 6h, not 5.8h. (Same kind of
    // discrepancy already called out in tests/schedule.test.ts for
    // calcFinish; the verified engine is authoritative over the spec's
    // rough illustration.)
    const updatedAt = laTime(2026, 1, 5, 7, 0); // Monday 7:00
    const now = laTime(2026, 1, 5, 14, 0); // Monday 2:00 PM
    const item = mkItem({ id: 'c1', type: 'Current', hours: { 1: 12 }, updatedAt: updatedAt.toISOString() });
    expect(remainingHours(item, 1, now)).toBe(6);
  });

  it('a PO/Scrape item does not burn down — its hours are a static remaining estimate', () => {
    const item = mkItem({ id: 'p1', type: 'PO', hours: { 1: 4 }, updatedAt: laTime(2026, 1, 1, 7, 0).toISOString() });
    expect(remainingHours(item, 1, laTime(2026, 1, 9, 7, 0))).toBe(4);
  });
});

describe('isStale', () => {
  it('flags a row not updated in over one working day (8h)', () => {
    const item = mkItem({ id: 's1', updatedAt: laTime(2026, 1, 5, 7, 0).toISOString() });
    expect(isStale(item, laTime(2026, 1, 5, 15, 0))).toBe(false); // ~7.8h elapsed working time
    expect(isStale(item, laTime(2026, 1, 6, 8, 0))).toBe(true); // just over 8h of working time later
  });
});

describe('lineSummary', () => {
  it('reports queued hours, runway, and the first gap', () => {
    const now = laTime(2026, 1, 5, 7, 0); // Monday 7:00
    const ready = mkItem({
      id: 'ready',
      type: 'PO',
      date: laTime(2026, 1, 1, 7, 0).toISOString(), // ready well before now
      hours: { 1: 2 },
    });
    const notYetReady = mkItem({
      id: 'later',
      type: 'PO',
      date: laTime(2026, 1, 8, 17, 0).toISOString(), // ready Fri 8:00 AM
      hours: { 1: 1 },
    });
    const summary = lineSummary([ready, notYetReady], 1, now);
    expect(summary.queuedHours).toBe(3);
    expect(summary.runwayHours).toBe(2); // only the already-ready item counts toward runway
    expect(summary.firstGap).not.toBeNull();
    expect(summary.firstGap!.start.getTime()).toBe(addWorkingMinutes(now, 2 * 60).getTime());
  });
});

describe('arrival unknown (incoming item with no date)', () => {
  it('stays off the schedule and out of queued hours, reported as unknownHours', () => {
    const now = laTime(2026, 1, 5, 7, 0);
    const known = mkItem({ id: 'k', type: 'PO', date: laTime(2026, 1, 1, 7, 0).toISOString(), hours: { 1: 2 } });
    const unknown = mkItem({ id: 'u', type: 'PO', date: null, hours: { 1: 5 } });
    const segs = scheduleLane([known, unknown], 1, now);
    expect(segs.some((s) => s.itemId === 'u')).toBe(false);
    const sum = lineSummary([known, unknown], 1, now);
    expect(sum.queuedHours).toBe(2);
    expect(sum.unknownHours).toBe(5);
  });
});
