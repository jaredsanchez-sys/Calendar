// Tent pole date math — extracted from the prototype so it can be unit tested.
// A tent pole is a multi-day retail moment (Black Friday, Amazon Prime Day, …) that
// covers a contiguous date range and carries an Amazon cut-off date.
//
// Everything here works on plain 'YYYY-MM-DD' strings and parses them as UTC midnight,
// so a user in any timezone gets the same day counts. Never feed these a local Date.

export interface TentPole {
  id: number;
  /** Display name (the event's `ship` field). */
  name: string;
  /** 'YYYY-MM-DD' — inclusive first day. */
  start: string;
  /** 'YYYY-MM-DD' — inclusive last day. */
  end: string;
  /** 'YYYY-MM-DD' Amazon cut-off, or null. */
  cutoff?: string | null;
}

/** How many accent colors the calendar cycles through for overlapping tent poles. */
export const TENT_POLE_COLOR_COUNT = 5;

const DAY_MS = 86400000;
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(s: unknown): s is string {
  return typeof s === 'string' && ISO_RE.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));
}

function utc(iso: string): number {
  return Date.parse(iso + 'T00:00:00Z');
}

/** Whole days from `a` to `b`. Positive when `b` is later. */
export function daysBetween(a: string, b: string): number {
  return Math.round((utc(b) - utc(a)) / DAY_MS);
}

/** `iso` shifted by n days, still as 'YYYY-MM-DD'. */
export function addDaysIso(iso: string, n: number): string {
  return new Date(utc(iso) + n * DAY_MS).toISOString().slice(0, 10);
}

/**
 * Normalize a calendar event into a TentPole. Returns null if it isn't one, or if its
 * dates are unusable. A missing/blank end date collapses to a single-day range.
 */
export function toTentPole(e: {
  id: number;
  type?: string;
  isTentPole?: boolean;
  ship?: string;
  date?: string;
  endDate?: string | null;
  cutoffDate?: string | null;
}): TentPole | null {
  if (!(e.type === 'tentpole' || e.isTentPole)) return null;
  if (!isIsoDate(e.date)) return null;
  const start = e.date;
  const end = isIsoDate(e.endDate) && daysBetween(start, e.endDate) >= 0 ? e.endDate : start;
  return {
    id: e.id,
    name: (e.ship || '').trim() || 'Tent Pole',
    start,
    end,
    cutoff: isIsoDate(e.cutoffDate) ? e.cutoffDate : null,
  };
}

/** Does this tent pole cover `dateIso` (start and end inclusive)? */
export function coversDate(tp: TentPole, dateIso: string): boolean {
  return daysBetween(tp.start, dateIso) >= 0 && daysBetween(dateIso, tp.end) >= 0;
}

/** Every day the tent pole covers, ascending, start and end inclusive. */
export function coveredDates(tp: TentPole): string[] {
  const span = daysBetween(tp.start, tp.end);
  if (span < 0) return [];
  const out: string[] = [];
  for (let i = 0; i <= span; i++) out.push(addDaysIso(tp.start, i));
  return out;
}

/** Do two tent poles share at least one day? */
export function overlaps(a: TentPole, b: TentPole): boolean {
  return daysBetween(a.start, b.end) >= 0 && daysBetween(b.start, a.end) >= 0;
}

/** Tent poles covering `dateIso`, ordered start date then id so stacking order is stable. */
export function polesForDate(poles: TentPole[], dateIso: string): TentPole[] {
  return poles
    .filter((tp) => coversDate(tp, dateIso))
    .sort((a, b) => daysBetween(b.start, a.start) || a.id - b.id);
}

/**
 * Badge text for the cut-off day, counted against the tent pole's START date.
 * cutoff 2026-11-20 + start 2026-11-28 → "Cutoff — 8 days out".
 */
export function cutoffLabel(cutoffIso: string, startIso: string): string {
  const d = daysBetween(cutoffIso, startIso);
  if (d > 0) return `Cutoff — ${d} day${d === 1 ? '' : 's'} out`;
  if (d === 0) return 'Cutoff — Day of';
  return 'Cutoff — Past';
}

/** One-line status for the detail card, relative to `todayIso`. */
export function tentPoleStatus(tp: TentPole, todayIso: string): string {
  const toStart = daysBetween(todayIso, tp.start);
  if (toStart > 0) return `Starts in ${toStart} day${toStart === 1 ? '' : 's'}`;
  const pastEnd = daysBetween(tp.end, todayIso);
  if (pastEnd > 0) return `Ended ${pastEnd} day${pastEnd === 1 ? '' : 's'} ago`;
  const day = daysBetween(tp.start, todayIso) + 1;
  const total = daysBetween(tp.start, tp.end) + 1;
  return `In progress: day ${day} of ${total}`;
}

/**
 * Give every tent pole a color index so no two that share a day share a color.
 * Greedy over poles sorted by start date: take the lowest index no overlapping,
 * already-assigned pole is using. More than TENT_POLE_COLOR_COUNT mutually
 * overlapping poles is beyond the palette, so those wrap around.
 */
export function assignTentPoleColors(poles: TentPole[]): Record<number, number> {
  const ordered = poles.slice().sort((a, b) => daysBetween(b.start, a.start) || a.id - b.id);
  const colors: Record<number, number> = {};
  ordered.forEach((tp, i) => {
    const taken = new Set<number>();
    ordered.forEach((other) => {
      if (other.id === tp.id) return;
      if (colors[other.id] === undefined) return;
      if (overlaps(tp, other)) taken.add(colors[other.id]);
    });
    let pick = -1;
    for (let c = 0; c < TENT_POLE_COLOR_COUNT; c++) {
      if (!taken.has(c)) {
        pick = c;
        break;
      }
    }
    colors[tp.id] = pick === -1 ? i % TENT_POLE_COLOR_COUNT : pick;
  });
  return colors;
}

export interface TentPoleValidation {
  /** Set when the tent pole must not be saved. */
  error?: string;
  /** Set when it's unusual but allowed. */
  warning?: string;
}

/**
 * Save-time validation. `end >= start` is a hard block; a cut-off after the start
 * date is only a soft warning (retail moments occasionally set one mid-event).
 */
export function validateTentPole(input: {
  name?: string;
  start?: string | null;
  end?: string | null;
  cutoff?: string | null;
}): TentPoleValidation {
  if (!isIsoDate(input.start)) return { error: 'A start date is required.' };
  if (!isIsoDate(input.end)) return { error: 'An end date is required.' };
  if (daysBetween(input.start, input.end) < 0) {
    return { error: 'End date must be on or after the start date.' };
  }
  if (input.cutoff) {
    if (!isIsoDate(input.cutoff)) return { error: 'Cut-off date is not a valid date.' };
    if (daysBetween(input.cutoff, input.start) < 0) {
      return { warning: 'Cut-off is after the start date — usually it lands before. Saved anyway.' };
    }
  }
  return {};
}
