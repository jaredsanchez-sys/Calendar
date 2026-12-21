import { describe, it, expect, afterEach } from 'vitest';
import {
  addWorkingMinutes,
  readyTime,
  scheduleLane,
  remainingHours,
  lineSummary,
  isStale,
  workingMinutesElapsed,
  laTime,
  setBlackouts,
  workableTime,
  snapToWorking,
  unscheduledReason,
  parsePOs,
  DEFAULT_HORIZON_DAYS,
  type Blackout,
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
    hold_until: over.hold_until,
    hold_reason: over.hold_reason,
  };
}

describe('readyTime — worked examples from spec §5', () => {
  it('PO Thu 7:00 → workable Thu 4:00 PM (8h = a full shift; on the line Fri 7:00)', () => {
    const arrival = laTime(2026, 1, 8, 7, 0); // Thursday
    const ready = readyTime({ type: 'PO', date: arrival.toISOString() }, arrival);
    expect(ready.getTime()).toBe(laTime(2026, 1, 8, 16, 0).getTime());
  });

  it('Scrape Tue 7:00 → workable Tue 10:10 AM', () => {
    const start = laTime(2026, 1, 6, 7, 0); // Tuesday
    const ready = readyTime({ type: 'Scrape', date: start.toISOString() }, start);
    expect(ready.getTime()).toBe(laTime(2026, 1, 6, 10, 10).getTime());
  });

  it('PO Fri 9:00 → workable Mon 11:30 AM', () => {
    // Fri 9:00–1:30 = 3h50 working; Mon 7:00 + 4h10 = 11:30.
    const arrival = laTime(2026, 1, 9, 9, 0); // Friday
    const ready = readyTime({ type: 'PO', date: arrival.toISOString() }, arrival);
    expect(ready.getTime()).toBe(laTime(2026, 1, 12, 11, 30).getTime()); // Monday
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

  it('Current hours never count down: what was typed is what is scheduled, starting at now', () => {
    const now = laTime(2026, 1, 5, 12, 0); // Monday noon
    const a = mkItem({ id: 'a', type: 'Current', hours: { 1: 2 }, updatedAt: laTime(2026, 1, 5, 7, 0).toISOString() });
    const b = mkItem({ id: 'b', type: 'Current', hours: { 1: 1 }, updatedAt: laTime(2026, 1, 5, 7, 0).toISOString() });
    const segs = scheduleLane([a, b], 1, now).filter((sg) => sg.kind !== 'gap');
    expect(segs.map((sg) => [sg.itemId, sg.kind, sg.hours])).toEqual([
      ['a', 'work', 2],
      ['b', 'work', 1],
    ]);
    expect(segs[0].start.getTime()).toBe(now.getTime());
    expect(segs[1].start.getTime()).toBe(segs[0].end.getTime()); // one at a time, back to back
  });
});

describe('remainingHours — manual only', () => {
  it('Current hours stay at what was typed, however long ago', () => {
    const item = mkItem({ id: 'c1', type: 'Current', hours: { 1: 12 }, updatedAt: laTime(2026, 1, 5, 7, 0).toISOString() });
    expect(remainingHours(item, 1, laTime(2026, 1, 7, 14, 0))).toBe(12);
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

describe('unscheduledReason — explains why an item never produced a segment', () => {
  it('no date entered: "no arrival date entered"', () => {
    const now = laTime(2026, 1, 5, 7, 0);
    const item = mkItem({ id: 'u', type: 'PO', date: null, hours: { 1: 5 } });
    expect(scheduleLane([item], 1, now).some((s) => s.itemId === 'u')).toBe(false);
    expect(unscheduledReason(item, 1, now)).toBe('no arrival date entered');
  });

  it('arrival beyond the scheduling horizon: names the horizon', () => {
    const now = laTime(2026, 1, 5, 7, 0);
    const farOut = laTime(2026, 1, 5 + DEFAULT_HORIZON_DAYS + 10, 7, 0);
    const item = mkItem({ id: 'f', type: 'PO', date: farOut.toISOString(), hours: { 1: 3 } });
    expect(scheduleLane([item], 1, now).some((s) => s.itemId === 'f')).toBe(false);
    expect(unscheduledReason(item, 1, now)).toBe(`beyond the ${DEFAULT_HORIZON_DAYS}-day scheduling horizon`);
  });

  it('marked done on the line: "marked done"', () => {
    const now = laTime(2026, 1, 5, 7, 0);
    const item = mkItem({
      id: 'd',
      type: 'PO',
      date: laTime(2026, 1, 1, 7, 0).toISOString(),
      hours: { 1: 3 },
      done: { 1: true },
    });
    expect(unscheduledReason(item, 1, now)).toBe('marked done');
  });

  it('no hours on this line: null (nothing to explain)', () => {
    const now = laTime(2026, 1, 5, 7, 0);
    const item = mkItem({ id: 'z', type: 'PO', date: null, hours: { 1: 0 } });
    expect(unscheduledReason(item, 1, now)).toBeNull();
  });

  it('a Current item is never "unscheduled" — it always schedules immediately', () => {
    const now = laTime(2026, 1, 5, 7, 0);
    const item = mkItem({ id: 'c', type: 'Current', date: null, hours: { 1: 3 } });
    expect(unscheduledReason(item, 1, now)).toBeNull();
  });

  it('actually scheduled: null', () => {
    const now = laTime(2026, 1, 5, 7, 0);
    const item = mkItem({ id: 'ok', type: 'PO', date: laTime(2026, 1, 1, 7, 0).toISOString(), hours: { 1: 2 } });
    expect(scheduleLane([item], 1, now).some((s) => s.itemId === 'ok')).toBe(true);
    expect(unscheduledReason(item, 1, now)).toBeNull();
  });
});

describe('workableTime — hold_until pushes the workable moment later, never earlier', () => {
  it('hold later than arrival: workable = hold, snapped to the next working moment', () => {
    const arrival = laTime(2026, 1, 8, 7, 0); // Thursday — ready Thu 4:00 PM
    const item = mkItem({
      id: 'h1',
      type: 'PO',
      date: arrival.toISOString(),
      hold_until: laTime(2026, 1, 8, 18, 0).toISOString(), // after Thursday's close
    });
    const workable = workableTime(item, arrival);
    expect(workable.getTime()).toBe(snapToWorking(laTime(2026, 1, 8, 18, 0)).getTime());
    expect(workable.getTime()).toBeGreaterThan(readyTime(item, arrival).getTime());
  });

  it('hold earlier than arrival: workable is unchanged (a hold only ever pushes later)', () => {
    const arrival = laTime(2026, 1, 8, 7, 0); // Thursday — ready Thu 4:00 PM
    const item = mkItem({
      id: 'h2',
      type: 'PO',
      date: arrival.toISOString(),
      hold_until: laTime(2026, 1, 6, 7, 0).toISOString(), // well before arrival
    });
    expect(workableTime(item, arrival).getTime()).toBe(readyTime(item, arrival).getTime());
  });

  it('no hold_until: workable === readyTime, unchanged behavior', () => {
    const arrival = laTime(2026, 1, 8, 7, 0);
    const item = mkItem({ id: 'h3', type: 'PO', date: arrival.toISOString() });
    expect(workableTime(item, arrival).getTime()).toBe(readyTime(item, arrival).getTime());
  });

  it('a hold on an arrival-unknown item does not schedule it — the hold alone never adds a date', () => {
    const now = laTime(2026, 1, 5, 7, 0);
    const unknown = mkItem({
      id: 'u-hold',
      type: 'PO',
      date: null,
      hold_until: laTime(2026, 1, 1, 7, 0).toISOString(),
      hours: { 1: 5 },
    });
    const segs = scheduleLane([unknown], 1, now);
    expect(segs.some((s) => s.itemId === 'u-hold')).toBe(false);
    const sum = lineSummary([unknown], 1, now);
    expect(sum.unknownHours).toBe(5);
  });

  it('scheduleLane routes incoming items through workableTime: a later hold delays the work segment', () => {
    const now = laTime(2026, 1, 5, 7, 0); // Monday 7:00
    const held = mkItem({
      id: 'held',
      type: 'PO',
      date: laTime(2026, 1, 1, 7, 0).toISOString(), // ready well before now
      hold_until: laTime(2026, 1, 9, 12, 0).toISOString(), // Friday noon
      hours: { 1: 1 },
    });
    const segs = scheduleLane([held], 1, now).filter((s) => s.kind === 'work');
    expect(segs[0].start.getTime()).toBe(snapToWorking(laTime(2026, 1, 9, 12, 0)).getTime());
  });
});

describe('blackouts — days off, holidays, partial days', () => {
  afterEach(() => setBlackouts([]));
  const bo = (over: Partial<Blackout>): Blackout => ({
    id: 'b', label: 'Off', startDate: '2026-01-06', endDate: '2026-01-06', allDay: true, startMin: 420, endMin: 960, lines: [], ...over,
  });
  const cur = (hours: Record<number, number>) =>
    mkItem({ id: 'c', type: 'Current', hours, updatedAt: laTime(2026, 1, 5, 7, 0).toISOString() });

  it('all-lines day off pushes work past it: 10h from Mon 7:00 ends Wed 9:10 instead of Tue 9:10', () => {
    const now = laTime(2026, 1, 5, 7, 0);
    expect(scheduleLane([cur({ 1: 10 })], 1, now)[0].end.getTime()).toBe(laTime(2026, 1, 6, 9, 10).getTime());
    setBlackouts([bo({})]);
    expect(scheduleLane([cur({ 1: 10 })], 1, now)[0].end.getTime()).toBe(laTime(2026, 1, 7, 9, 10).getTime());
  });

  it('a day off only stops receiving when it says so', () => {
    const po = { type: 'PO' as const, date: laTime(2026, 1, 5, 12, 0).toISOString() };
    const now = laTime(2026, 1, 5, 12, 0);
    expect(readyTime(po, now).getTime()).toBe(laTime(2026, 1, 6, 11, 30).getTime());
    setBlackouts([bo({ lines: [2] })]);
    expect(readyTime(po, now).getTime()).toBe(laTime(2026, 1, 6, 11, 30).getTime());
    setBlackouts([bo({})]); // all lines, production only
    expect(readyTime(po, now).getTime()).toBe(laTime(2026, 1, 6, 11, 30).getTime());
    setBlackouts([bo({ receiving: true, inbound: true })]); // holiday-style
    expect(readyTime(po, now).getTime()).toBe(laTime(2026, 1, 7, 11, 30).getTime());
  });

  it('work on the floor never starts inside a day off — it starts when the line is back', () => {
    // Line off Tue 7:00–4:00. Now = Tue 2:27 PM.
    setBlackouts([bo({ allDay: false, startMin: 420, endMin: 960 })]);
    const now = laTime(2026, 1, 6, 14, 27);
    const seg = scheduleLane([cur({ 1: 1 })], 1, now)[0];
    expect(seg.start.getTime()).toBe(laTime(2026, 1, 7, 7, 0).getTime());
    expect(seg.end.getTime()).toBe(laTime(2026, 1, 7, 8, 0).getTime());
  });

  it('teams: receiving pauses only the 5h, inbound pauses verify/upload + pick, production only the lines', () => {
    // Days off below are Tue 1/6 only. Arrivals Tue 7:00.
    const po = { type: 'PO' as const, date: laTime(2026, 1, 6, 7, 0).toISOString() };
    const scrape = { type: 'Scrape' as const, date: laTime(2026, 1, 6, 7, 0).toISOString() };
    const now = laTime(2026, 1, 6, 7, 0);
    expect(readyTime(po, now).getTime()).toBe(laTime(2026, 1, 6, 16, 0).getTime()); // baseline Tue 4:00 PM
    // Receiving off Tue: receive runs Wed 7:00–12:50, inbound 3h → Wed 4:00 PM.
    setBlackouts([bo({ production: false, receiving: true })]);
    expect(readyTime(po, now).getTime()).toBe(laTime(2026, 1, 7, 16, 0).getTime());
    // A scrape has no receiving step: untouched, Tue 10:10.
    expect(readyTime(scrape, now).getTime()).toBe(laTime(2026, 1, 6, 10, 10).getTime());
    // Inbound off Tue: scrape slides to Wed 10:10.
    setBlackouts([bo({ production: false, inbound: true })]);
    expect(readyTime(scrape, now).getTime()).toBe(laTime(2026, 1, 7, 10, 10).getTime());
    // Receiving + inbound off but production on-shift: lines keep working (2h from Tue 7:00 → 9:10).
    setBlackouts([bo({ production: false, receiving: true, inbound: true })]);
    expect(scheduleLane([cur({ 1: 2 })], 1, now)[0].end.getTime()).toBe(laTime(2026, 1, 6, 9, 10).getTime());
    // Production only (the default, a shutdown): readiness untouched, line work pushed to Wed.
    setBlackouts([bo({})]);
    expect(readyTime(po, now).getTime()).toBe(laTime(2026, 1, 6, 16, 0).getTime());
    expect(scheduleLane([cur({ 1: 2 })], 1, now)[0].end.getTime()).toBe(laTime(2026, 1, 7, 9, 10).getTime());
  });

  it('a time window on one line only shifts that line', () => {
    const now = laTime(2026, 1, 5, 7, 0);
    setBlackouts([bo({ startDate: '2026-01-05', endDate: '2026-01-05', allDay: false, startMin: 420, endMin: 540, lines: [1] })]);
    expect(scheduleLane([cur({ 1: 1 })], 1, now)[0].end.getTime()).toBe(laTime(2026, 1, 5, 10, 0).getTime());
    expect(scheduleLane([cur({ 2: 1 })], 2, now)[0].end.getTime()).toBe(laTime(2026, 1, 5, 8, 0).getTime());
  });

  it('a date range blocks every day in it, and the off time is not counted as idle', () => {
    setBlackouts([bo({ startDate: '2026-01-06', endDate: '2026-01-08' })]);
    expect(workingMinutesElapsed(laTime(2026, 1, 5, 16, 0), laTime(2026, 1, 9, 7, 0), 3)).toBe(0);
    expect(addWorkingMinutes(laTime(2026, 1, 5, 15, 0), 120, 3).getTime()).toBe(laTime(2026, 1, 9, 8, 0).getTime());
  });
});

describe('parsePOs — must agree with supabase/13_lh_archive.sql\'s lh_archive_parse_pos', () => {
  it('pulls a PO number out of parentheses', () => {
    expect(parsePOs('Pearl (Illy 923)', null)).toEqual(['923']);
  });

  it('a 2-digit token like the date in "Scrape 12.21" is never a PO', () => {
    expect(parsePOs('Scrape 12.21', null)).toEqual([]);
  });

  it('a "POs 941, 942" mention in the note yields both numbers', () => {
    expect(new Set(parsePOs('Mystery shipment', 'POs 941, 942'))).toEqual(new Set(['941', '942']));
  });

  it('a single "PO 1234" mention', () => {
    expect(parsePOs('Krabby Patty', 'PO 1234')).toEqual(['1234']);
  });

  it('dedupes a number mentioned in both name and note', () => {
    expect(parsePOs('Pearl (923)', 'PO 923')).toEqual(['923']);
  });

  it('no parens, no PO mention: nothing parsed even if a 3-digit number is present', () => {
    expect(parsePOs('Floor queue item 123', null)).toEqual([]);
  });

  it('handles null/undefined name and note', () => {
    expect(parsePOs(undefined, undefined)).toEqual([]);
    expect(parsePOs(null, null)).toEqual([]);
  });
});
