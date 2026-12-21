// Pure scheduling module for the Line Hours tab. No DOM, no Supabase.
//
// Timezone: every computation here happens in warehouse-local time, which is
// America/Los_Angeles — fixed, per TASK.md's addendum, regardless of where the
// server or the viewing browser actually is. We never read `date.getHours()` /
// `date.getDay()` directly (those reflect the *runtime's* local timezone, which
// in prod is UTC and in a browser could be anything). Instead every Date is
// resolved to its Los Angeles wall-clock parts via `laParts`, and wall-clock
// parts are turned back into a real instant via `laDateFromWallClock`. Those
// LA-local parts feed `SCHEDULE` / `advanceWithinDay` from lib/schedule.ts
// unmodified — the schedule itself is defined in warehouse wall-clock terms,
// so this is the only place that needs the timezone conversion.
import { SCHEDULE, advanceWithinDay, type DayConfig } from './schedule';

export const WAREHOUSE_TZ = 'America/Los_Angeles';

export type LineHoursItemType = 'PO' | 'Scrape' | 'Current';
export type Line = 1 | 2 | 3 | 4;

export interface LineHoursItem {
  id: string;
  name: string;
  type: LineHoursItemType;
  /** ISO instant string. PO = arrival. Scrape = when verify/upload starts. Current = unused. */
  date?: string | null;
  hours: Partial<Record<Line, number>>;
  priority?: boolean;
  done?: Partial<Record<Line, boolean>>;
  /** ISO instant string, set on every edit. Current work burns down from this moment. */
  updatedAt: string;
  updatedBy?: string;
  note?: string;
  /** Manual override of the calendar-derived confirm/tentative status. null/absent = Auto. */
  po_status?: 'confirmed' | 'tentative' | null;
  /**
   * ISO instant string. Pushes the workable moment later than the normal arrival+receiving
   * buffer — e.g. the product physically arrived but the listings aren't live yet. Never
   * changes `date`/`po_status`/effectiveArrival; see workableTime. null/absent = no hold.
   */
  hold_until?: string | null;
  /** Optional short free-text note shown alongside the hold tag ("listings not live"). */
  hold_reason?: string | null;
  /**
   * Raw line_hours_items.sort_order, populated on load. Drives "On the floor" order — both the
   * work-list section and scheduleLane's Current-item order below — so the list and the board
   * always agree. undefined for an item that hasn't been saved yet. See
   * supabase/11_lh_floor_order.sql for the initial upload-order backfill.
   */
  sortOrder?: number;
}

export type SegmentKind = 'work' | 'unconfirmed' | 'gap';

export interface Segment {
  kind: SegmentKind;
  itemId?: string;
  start: Date;
  end: Date;
  hours: number;
}

export interface LineSummary {
  queuedHours: number;
  /** Hours on incoming items whose arrival is unknown (no date) — not scheduled. */
  unknownHours: number;
  runwayHours: number;
  firstGap: { start: Date; hours: number } | null;
}

// --- Los Angeles wall-clock conversion -------------------------------------

interface LAParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  weekday: number; // 0 = Sun .. 6 = Sat, matches SCHEDULE's keys
}

const WEEKDAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const WEEKDAY_ABBR = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const laFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: WAREHOUSE_TZ,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  weekday: 'short',
});

export function laParts(date: Date): LAParts {
  const parts = laFormatter.formatToParts(date).reduce((acc, p) => {
    acc[p.type] = p.value;
    return acc;
  }, {} as Record<string, string>);
  return {
    year: +parts.year,
    month: +parts.month,
    day: +parts.day,
    hour: +parts.hour,
    minute: +parts.minute,
    weekday: WEEKDAY_INDEX[parts.weekday],
  };
}

/** Inverse of laParts: the real instant for a given LA wall-clock moment. */
function laDateFromWallClock(year: number, month: number, day: number, minuteOfDay: number): Date {
  const hour = Math.floor(minuteOfDay / 60);
  const minute = minuteOfDay % 60;
  const wantAsUTC = Date.UTC(year, month - 1, day, hour, minute, 0);
  const guess = new Date(wantAsUTC);
  const got = laParts(guess);
  const gotAsUTC = Date.UTC(got.year, got.month - 1, got.day, got.hour, got.minute, 0);
  // `guess` is off by exactly the LA UTC offset (DST-aware); correct for it.
  return new Date(guess.getTime() + (wantAsUTC - gotAsUTC));
}

/** Test/UI helper: build the instant corresponding to a given LA wall-clock date+time. */
export function laTime(year: number, month: number, day: number, hour: number, minute: number = 0): Date {
  return laDateFromWallClock(year, month, day, hour * 60 + minute);
}

/** The calendar date one Gregorian day after (year, month, day), timezone-independent. */
function nextCalendarDay(year: number, month: number, day: number): { year: number; month: number; day: number; weekday: number } {
  const d = new Date(Date.UTC(year, month - 1, day + 1));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), weekday: d.getUTCDay() };
}

/** The Monday on/before the LA calendar date containing `date` (pure calendar math, no instant involved). */
export function mondayOfLAWeek(date: Date): { year: number; month: number; day: number } {
  const p = laParts(date);
  const daysSinceMonday = (p.weekday + 6) % 7; // Mon=1 -> 0 ... Sun=0 -> 6
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day - daysSinceMonday));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

/** Monday..Friday calendar dates of the LA week containing `date`, for the week calendar view. */
export function laWeekDates(date: Date): Array<{ year: number; month: number; day: number; weekday: number }> {
  const mon = mondayOfLAWeek(date);
  const out = [{ ...mon, weekday: 1 }];
  let cur = mon;
  for (let i = 0; i < 4; i++) {
    const next = nextCalendarDay(cur.year, cur.month, cur.day);
    out.push(next);
    cur = next;
  }
  return out;
}

/** Format a Date as the value a `<input type="datetime-local">` expects, in LA wall-clock time. */
export function toLAInputValue(date: Date): string {
  const p = laParts(date);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** Inverse of toLAInputValue: parses a `datetime-local` value as an LA wall-clock moment. */
export function fromLAInputValue(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value || '');
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number) as unknown as number[];
  return laTime(y, mo, d, h, mi);
}

export function fmtLAClock(date: Date): string {
  const p = laParts(date);
  const h12 = p.hour % 12 === 0 ? 12 : p.hour % 12;
  const ampm = p.hour < 12 ? 'AM' : 'PM';
  return `${h12}:${String(p.minute).padStart(2, '0')} ${ampm}`;
}

export function fmtLAWeekdayClock(date: Date): string {
  return `${WEEKDAY_ABBR[laParts(date).weekday]} ${fmtLAClock(date)}`;
}

// --- Working-time arithmetic (built on SCHEDULE + advanceWithinDay) --------

const MAX_DAY_WALK = 400;

// --- Blackouts (days off, holidays, partial days) ---------------------------
// A blackout removes working time on a date range, either all day or a time window that
// repeats on each day in the range. `lines` empty = every line, otherwise only those lines.
// Each blackout says which teams are off: production (the lines), receiving (5h receive/putaway)
// and inbound (verify/upload + pick). A shutdown is production only; a holiday is all three.
// `lines` only narrows production.
export interface Blackout {
  id: string;
  label: string;
  startDate: string; // YYYY-MM-DD, warehouse local date
  endDate: string; // YYYY-MM-DD, inclusive
  allDay: boolean;
  startMin: number; // minutes from midnight (ignored when allDay)
  endMin: number;
  lines: Line[]; // [] = all lines
  production?: boolean; // default true — lines stop
  receiving?: boolean; // true = receive/putaway stops
  inbound?: boolean; // true = verify/upload + pick stop
}

/** Which clock a working-time calc runs on: a line (production) or a support team. */
export type Clock = Line | 'receiving' | 'inbound';

let BLACKOUTS: Blackout[] = [];
export function setBlackouts(list: Blackout[]): void {
  BLACKOUTS = (list || []).slice();
}
export function getBlackouts(): Blackout[] {
  return BLACKOUTS;
}

export function ymd(p: { year: number; month: number; day: number }): string {
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

function hits(b: Blackout, clock: Clock): boolean {
  if (clock === 'receiving') return !!b.receiving;
  if (clock === 'inbound') return !!b.inbound;
  return b.production !== false && (!b.lines.length || b.lines.includes(clock));
}

/** Blackouts that touch this date on this clock. No clock = receiving (back-compat). */
export function blackoutsOn(p: { year: number; month: number; day: number }, clock?: Clock): Blackout[] {
  const d = ymd(p);
  const c: Clock = clock ?? 'receiving';
  return BLACKOUTS.filter((b) => b.startDate <= d && d <= (b.endDate || b.startDate) && hits(b, c));
}

/** The day's shift for this line with blackouts folded in as extra breaks; undefined = no work that day. */
export function dayConfigFor(p: { year: number; month: number; day: number; weekday: number }, line?: Clock): DayConfig | undefined {
  const base: DayConfig | undefined = SCHEDULE[p.weekday];
  if (!base) return undefined;
  const bos = blackoutsOn(p, line);
  if (!bos.length) return base;
  if (bos.some((b) => b.allDay)) return undefined;
  const spans: Array<[number, number]> = base.breaks.map(([s, d]) => [s, s + d] as [number, number]);
  for (const b of bos) {
    const lo = Math.max(base.start, b.startMin);
    const hi = Math.min(base.end, b.endMin);
    if (hi > lo) spans.push([lo, hi]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const sp of spans) {
    const last = merged[merged.length - 1];
    if (last && sp[0] <= last[1]) last[1] = Math.max(last[1], sp[1]);
    else merged.push([sp[0], sp[1]]);
  }
  return { ...base, breaks: merged.map(([a, b]) => [a, b - a] as [number, number]) };
}

/**
 * Adds `minutes` of WORKING time to `start`, skipping breaks, after-hours and
 * weekends. If `start` itself falls outside a shift (after hours, weekend, or
 * mid-break), the first working minute begins at the next working moment —
 * `advanceWithinDay` already guarantees this: a fromMin before cfg.start snaps
 * forward, a fromMin at/after cfg.end returns finishedMin=null (so the day-walk
 * below moves to the next day), and a fromMin inside a break skips to the
 * break's end before any work is consumed.
 */
export function addWorkingMinutes(start: Date, minutes: number, line?: Clock): Date {
  let work = Math.max(0, Math.round(minutes));
  if (work === 0) return new Date(start);

  let p = laParts(start);
  for (let i = 0; i < MAX_DAY_WALK; i++) {
    const cfg: DayConfig | undefined = dayConfigFor(p, line);
    if (cfg) {
      const fromMin = p.hour * 60 + p.minute;
      const { finishedMin, remainingWork } = advanceWithinDay(cfg, fromMin, work);
      if (finishedMin !== null) {
        return laDateFromWallClock(p.year, p.month, p.day, finishedMin);
      }
      work = remainingWork;
    }
    const next = nextCalendarDay(p.year, p.month, p.day);
    p = { year: next.year, month: next.month, day: next.day, hour: 0, minute: 0, weekday: next.weekday };
  }
  return laDateFromWallClock(p.year, p.month, p.day, p.hour * 60 + p.minute);
}

function workingMinutesInDay(cfg: DayConfig, fromMin: number, toMin: number): number {
  const lo = Math.max(fromMin, cfg.start);
  const hi = Math.min(toMin, cfg.end);
  if (hi <= lo) return 0;
  let total = hi - lo;
  for (const [s, d] of cfg.breaks) {
    const bStart = s;
    const bEnd = s + d;
    const overlap = Math.min(hi, bEnd) - Math.max(lo, bStart);
    if (overlap > 0) total -= overlap;
  }
  return Math.max(0, total);
}

/** Total WORKING minutes between two instants (0 if `to` is not after `from`). */
export function workingMinutesElapsed(from: Date, to: Date, line?: Clock): number {
  if (to.getTime() <= from.getTime()) return 0;
  let total = 0;
  let p = laParts(from);
  const toP = laParts(to);
  const sameDay = (a: LAParts, b: LAParts) => a.year === b.year && a.month === b.month && a.day === b.day;

  for (let i = 0; i < MAX_DAY_WALK; i++) {
    const cfg: DayConfig | undefined = dayConfigFor(p, line);
    const isLastDay = sameDay(p, toP);
    const fromMinOfDay = p.hour * 60 + p.minute;
    const toMinOfDay = isLastDay ? toP.hour * 60 + toP.minute : 1440;
    if (cfg) total += workingMinutesInDay(cfg, fromMinOfDay, toMinOfDay);
    if (isLastDay) break;
    const next = nextCalendarDay(p.year, p.month, p.day);
    p = { year: next.year, month: next.month, day: next.day, hour: 0, minute: 0, weekday: next.weekday };
  }
  return total;
}

/** First moment work can actually happen on this clock at/after `at` (skips breaks, after-hours, weekends, days off). */
export function nextWorkingMoment(at: Date, line?: Clock): Date {
  return new Date(addWorkingMinutes(at, 1, line).getTime() - 60_000);
}

// --- Ready time (spec §5) ---------------------------------------------------

export function readyTime(item: Pick<LineHoursItem, 'type' | 'date'>, now: Date): Date {
  if (item.type === 'Current' || !item.date) return now;
  const start = new Date(item.date);
  if (item.type === 'PO') {
    const received = addWorkingMinutes(start, 5 * 60, 'receiving');
    const uploaded = addWorkingMinutes(received, 2 * 60, 'inbound');
    return addWorkingMinutes(uploaded, 1 * 60, 'inbound');
  }
  // Scrape — inbound only
  const uploaded = addWorkingMinutes(start, 2 * 60, 'inbound');
  return addWorkingMinutes(uploaded, 1 * 60, 'inbound');
}

/** Snaps an instant forward to the next moment work can actually happen (see nextWorkingMoment). */
export function snapToWorking(at: Date): Date {
  return nextWorkingMoment(at);
}

/**
 * Workable = whichever is later: the normal ready time (arrival + receiving/upload/verify), or
 * `hold_until` snapped to the next working moment. A hold only ever pushes work LATER — it never
 * changes `date`/`po_status`/effectiveArrival, and when hold_until is null this is just readyTime.
 */
export function workableTime(item: Pick<LineHoursItem, 'type' | 'date' | 'hold_until'>, now: Date): Date {
  const ready = readyTime(item, now);
  if (!item.hold_until) return ready;
  const held = snapToWorking(new Date(item.hold_until));
  return held > ready ? held : ready;
}

// --- Per-line helpers --------------------------------------------------------

function hoursFor(item: LineHoursItem, line: Line): number {
  return item.hours?.[line] || 0;
}

function isDone(item: LineHoursItem, line: Line): boolean {
  return !!item.done?.[line];
}

/**
 * Hours left on an item = exactly what was typed. No automatic countdown: lines 1, 2 and 4 run
 * one shipment at a time (line 3 can run several), so draining every Current row on a line at
 * once was wrong. Leads update the hours by hand; Done takes the row off that line.
 * `now` is kept so callers don't change.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function remainingHours(item: LineHoursItem, line: Line, now: Date): number {
  return hoursFor(item, line);
}

/** Rows not updated in over one working day (8h, the Mon–Thu shift length) get a stale marker. */
export function isStale(item: LineHoursItem, now: Date): boolean {
  return workingMinutesElapsed(new Date(item.updatedAt), now) > 8 * 60;
}

// How far past `now` to keep generating trailing gap segments once the queue
// runs dry, so scheduleLane always returns a finite list. Matches calcFinish's
// existing 60-day default elsewhere in this codebase (lib/schedule.ts).
export const DEFAULT_HORIZON_DAYS = 60;

function addCalendarDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

/**
 * Builds the ordered work/unconfirmed/gap segments for one line, per spec §6–7
 * as refined by TASK.md's addendum:
 *  - Current work schedules first, from `now`, in table order, and never
 *    gets preempted.
 *  - If a Current item's estimate has already run out (and it isn't marked
 *    Done), the burnt-out portion becomes an `unconfirmed` segment running
 *    from the moment it ran out up to `now` only — never projected past now,
 *    and with no gap before or inside it. Whatever is queued behind it on
 *    that line is free to start at `now`.
 *  - Then incoming (PO/Scrape) items in ready-time order; Priority only
 *    breaks ties among items already ready at the moment the line frees up,
 *    and never interrupts a job already running.
 *  - A line free with nothing ready becomes a `gap` up to the next ready
 *    item (or the horizon, if nothing else is queued).
 */
export function scheduleLane(items: LineHoursItem[], line: Line, now: Date): Segment[] {
  const segments: Segment[] = [];
  const horizon = addCalendarDays(now, DEFAULT_HORIZON_DAYS);
  let cursor = new Date(now);

  // Current items run in floor order (sortOrder), not however they happen to sit in `items` —
  // this is the one place the list's manual-reorder/upload-order result reaches the schedule.
  const currentItems = items
    .filter((it) => it.type === 'Current' && !isDone(it, line) && hoursFor(it, line) > 0)
    .slice()
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  for (const item of currentItems) {
    const updatedAt = new Date(item.updatedAt);
    const original = hoursFor(item, line);
    const remaining = remainingHours(item, line, now);
    if (remaining > 0) {
      const start = nextWorkingMoment(cursor, line);
      const end = addWorkingMinutes(start, remaining * 60, line);
      segments.push({ kind: 'work', itemId: item.id, start, end, hours: remaining });
      cursor = end;
    } else {
      const finishTime = addWorkingMinutes(updatedAt, original * 60, line);
      const start = finishTime < cursor ? finishTime : cursor;
      if (cursor.getTime() > start.getTime()) {
        segments.push({
          kind: 'unconfirmed',
          itemId: item.id,
          start,
          end: new Date(cursor),
          hours: workingMinutesElapsed(start, cursor, line) / 60,
        });
      }
      // cursor is left at `now` — nothing behind this item is pushed out by it.
    }
  }

  interface Candidate {
    item: LineHoursItem;
    idx: number;
    ready: Date;
    hours: number;
  }
  const remainingIncoming: Candidate[] = items
    // An incoming item with no date = arrival unknown (waiting on the vendor). It stays off the
    // schedule until someone enters a date, so it can't fake work being available.
    .filter((it) => it.type !== 'Current' && !!it.date && !isDone(it, line) && hoursFor(it, line) > 0)
    .map((it, idx) => ({ item: it, idx, ready: workableTime(it, now), hours: hoursFor(it, line) }));

  while (remainingIncoming.length && cursor < horizon) {
    const ready = remainingIncoming.filter((c) => c.ready <= cursor);
    if (ready.length) {
      ready.sort(
        (a, b) =>
          Number(!!b.item.priority) - Number(!!a.item.priority) ||
          a.ready.getTime() - b.ready.getTime() ||
          a.idx - b.idx,
      );
      const pick = ready[0];
      const start = nextWorkingMoment(cursor, line);
      const end = addWorkingMinutes(start, pick.hours * 60, line);
      segments.push({ kind: 'work', itemId: pick.item.id, start, end, hours: pick.hours });
      cursor = end;
      remainingIncoming.splice(remainingIncoming.indexOf(pick), 1);
    } else {
      const nextReady = remainingIncoming.reduce((min, c) => (c.ready < min ? c.ready : min), remainingIncoming[0].ready);
      const gapEnd = nextReady < horizon ? nextReady : horizon;
      segments.push({ kind: 'gap', start: new Date(cursor), end: gapEnd, hours: workingMinutesElapsed(cursor, gapEnd, line) / 60 });
      cursor = gapEnd;
    }
  }

  if (cursor < horizon) {
    segments.push({ kind: 'gap', start: new Date(cursor), end: horizon, hours: workingMinutesElapsed(cursor, horizon, line) / 60 });
  }

  return segments;
}

/**
 * Explains why an item never shows up as a segment on `line`, for display only — this reads the
 * same state scheduleLane filters on but never changes scheduling. Returns null if the item is
 * actually scheduled (or has no hours on this line to schedule in the first place).
 */
export function unscheduledReason(item: LineHoursItem, line: Line, now: Date): string | null {
  if (item.type === 'Current') return null;
  if (hoursFor(item, line) <= 0) return null;
  if (isDone(item, line)) return 'marked done';
  if (!item.date) return 'no arrival date entered';
  const ready = workableTime(item, now);
  const horizon = addCalendarDays(now, DEFAULT_HORIZON_DAYS);
  if (ready >= horizon) return `beyond the ${DEFAULT_HORIZON_DAYS}-day scheduling horizon`;
  return null;
}

/** Per-line summary: hours queued, runway (workable now), first gap. */
export function lineSummary(items: LineHoursItem[], line: Line, now: Date): LineSummary {
  const unknownHours = items.reduce(
    (sum, it) => (it.type !== 'Current' && !it.date && !isDone(it, line) ? sum + hoursFor(it, line) : sum),
    0,
  );
  const queuedHours = items.reduce((sum, it) => {
    if (isDone(it, line) || hoursFor(it, line) <= 0) return sum;
    if (it.type !== 'Current' && !it.date) return sum;
    return sum + (it.type === 'Current' ? remainingHours(it, line, now) : hoursFor(it, line));
  }, 0);

  const segments = scheduleLane(items, line, now);
  let runwayHours = 0;
  for (const seg of segments) {
    if (seg.kind !== 'work') break;
    runwayHours += seg.hours;
  }
  const firstGap = segments.find((s) => s.kind === 'gap');

  return {
    queuedHours,
    unknownHours,
    runwayHours,
    firstGap: firstGap ? { start: firstGap.start, hours: firstGap.hours } : null,
  };
}

// --- PO number parsing (supabase/13_lh_archive.sql's lh_archive_parse_pos, in JS) --------------
// Best-effort: numbers inside parentheses, e.g. "Pearl (Illy 923)" -> ["923"], plus numbers next
// to a "PO"/"POs" mention, e.g. "POs 941, 942" -> ["941", "942"]. A 3-4 digit number (or any 9xx
// number) is treated as a PO; shorter tokens like the "12" / "21" in "Scrape 12.21" never match,
// so that parses to []. Used for the archive's display column and search, never for correctness —
// keep this in exact agreement with the SQL version's test cases (see LH_ARCHIVE_SPEC.md).
const PO_NUM_RE = /\b(9\d{2}|\d{3,4})\b/;
const PO_MENTION_RE = /\bPOs?\b[:#.]?\s*((?:9\d{2}|\d{3,4})(?:\s*(?:,|&|and)\s*(?:9\d{2}|\d{3,4}))*)/gi;

function extractPoNumbers(text: string, found: Set<string>): void {
  const re = new RegExp(PO_NUM_RE.source, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) found.add(m[1]);
}

export function parsePOs(name?: string | null, note?: string | null): string[] {
  const text = `${name ?? ''} ${note ?? ''}`;
  const found = new Set<string>();

  const parenRe = /\(([^)]*)\)/g;
  let m: RegExpExecArray | null;
  while ((m = parenRe.exec(text))) extractPoNumbers(m[1], found);

  while ((m = PO_MENTION_RE.exec(text))) extractPoNumbers(m[1], found);
  PO_MENTION_RE.lastIndex = 0; // global regexes retain lastIndex between calls — reset for the next invocation

  return Array.from(found);
}
