// Pure matching/status logic for Line Hours CONFIRMED vs TENTATIVE incoming POs.
// No DOM, no Supabase — only reads calendar events and Line Hours items passed in.
import { laParts, laTime } from './linehours';
import type { LineHoursItem } from './linehours';

export interface MatchableEvent {
  type: string;
  date: string;
  ship?: string | null;
  po?: string | null;
}

export type PoConfirmStatus = 'confirmed' | 'confirmed_tba' | 'tentative';

export interface PoStatusResult {
  status: PoConfirmStatus;
  event?: MatchableEvent;
  effectiveArrival: Date | null;
  dateMismatch?: string;
  /** True when a manual po_status override (not the calendar) produced this result. */
  manual?: boolean;
  /** True when the item has no date at all — the calendar never confirms these (see poStatus). */
  arrivalUnknown?: boolean;
}

const SANITY_RANGE_CAP = 200;

// Matches "9 AM", "11AM", "-10 AM", "8am", "(8AM)", "(ETA 6am )", "8 am", with
// optional leading "ETA" and optional surrounding parens — always separated
// from any PO number by at least a space/dash, so it never eats into a
// 3-digit PO token.
const TIME_RE_G = /\(?\s*(?:eta\s+)?\d{1,2}(?::\d{2})?\s*[ap]\.?\s*m\.?\s*\)?/gi;
const TIME_RE = /\(?\s*(?:eta\s+)?(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s*m\.?\s*\)?/i;

const BRAND_ALIASES: Record<string, string> = { hs: 'heartbeat' };

export function normPo(s: string | null | undefined): string {
  return (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function brandKey(brand: string | null | undefined): string {
  const n = normPo(brand);
  return BRAND_ALIASES[n] || n;
}

function brandsMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const ka = brandKey(a);
  const kb = brandKey(b);
  if (!ka || !kb) return false;
  return ka === kb || ka.startsWith(kb) || kb.startsWith(ka);
}

export interface ExtractedPoNumbers {
  brand: string | null;
  numbers: number[];
}

export function extractPoNumbers(title: string | null | undefined): ExtractedPoNumbers {
  const t = title || '';
  const brandMatch = t.match(/^\s*([A-Za-z][A-Za-z&.'-]*)/);
  const brand = brandMatch ? brandMatch[1] : null;

  let rest = t.replace(TIME_RE_G, ' ');

  const numbers: number[] = [];
  const seen = new Set<number>();
  const push = (n: number) => {
    if (!seen.has(n)) {
      seen.add(n);
      numbers.push(n);
    }
  };

  rest = rest.replace(/(\d+)\s*-\s*(\d+)/g, (_full, a: string, b: string) => {
    const start = parseInt(a, 10);
    const end = parseInt(b, 10);
    if (end >= start && end - start <= SANITY_RANGE_CAP) {
      for (let n = start; n <= end; n++) push(n);
    } else {
      push(start);
      push(end);
    }
    return ' ';
  });

  const singleRe = /\d+/g;
  let m: RegExpExecArray | null;
  while ((m = singleRe.exec(rest))) {
    push(parseInt(m[0], 10));
  }

  return { brand, numbers };
}

export function parseTitleTime(title: string | null | undefined): { h: number; m: number } | null {
  const t = title || '';
  if (/\btba\b/i.test(t)) return null;
  const m = t.match(TIME_RE);
  if (!m) return null;
  let h = parseInt(m[1], 10);
  const mins = m[2] ? parseInt(m[2], 10) : 0;
  const ap = m[3].toLowerCase();
  if (h === 12) h = ap === 'a' ? 0 : 12;
  else if (ap === 'p') h += 12;
  if (h < 0 || h > 23 || mins < 0 || mins > 59) return null;
  return { h, m: mins };
}

function eventTitleFields(ev: MatchableEvent): string[] {
  return [ev.po, ev.ship].filter((s): s is string => !!s && s.trim().length > 0);
}

function eventPoNumbers(ev: MatchableEvent): ExtractedPoNumbers {
  const fields = eventTitleFields(ev).map(extractPoNumbers);
  const numbers = Array.from(new Set(fields.flatMap(f => f.numbers)));
  const brand = fields.find(f => f.brand)?.brand || null;
  return { brand, numbers };
}

function eventTime(ev: MatchableEvent): { h: number; m: number } | null {
  for (const field of eventTitleFields(ev)) {
    const t = parseTitleTime(field);
    if (t) return t;
  }
  // A bare "TBA"/"time tba" in either field still counts as "no time" even
  // when the other field has no time-shaped text at all to match TIME_RE.
  return null;
}

function isCountedEvent(ev: MatchableEvent): boolean {
  return ev.type === 'inbound' || ev.type === 'ib_tent';
}

export function matchEvent(item: Pick<LineHoursItem, 'name'>, events: MatchableEvent[]): MatchableEvent | null {
  const { brand: itemBrand, numbers: itemNums } = extractPoNumbers(item.name);
  if (!itemNums.length) return null;

  const candidates = (events || []).filter(isCountedEvent).filter(ev => {
    const { numbers } = eventPoNumbers(ev);
    return numbers.some(n => itemNums.includes(n));
  });
  if (!candidates.length) return null;

  let pool = candidates;
  if (itemBrand) {
    const brandMatches = candidates.filter(ev => brandsMatch(itemBrand, eventPoNumbers(ev).brand));
    if (brandMatches.length) pool = brandMatches;
  }

  pool = pool.slice().sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  return pool[pool.length - 1];
}

// Calendar events store `date` as a plain "YYYY-MM-DD" LA calendar day (see
// prototype.ts's `iso()` / string-equality day comparisons) — never a UTC
// instant. Parsing that via `new Date(...)` + laParts would shift it back a
// day (UTC midnight is 4pm the previous day in LA), so plain day strings are
// read directly instead of going through the timezone conversion.
export function dayPartsOf(dateStr: string): { year: number; month: number; day: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr || '');
  if (m) return { year: +m[1], month: +m[2], day: +m[3] };
  return laParts(new Date(dateStr));
}

function fmtMMDD(p: { month: number; day: number }): string {
  const mm = String(p.month).padStart(2, '0');
  const dd = String(p.day).padStart(2, '0');
  return `${mm}/${dd}`;
}

export function poStatus(
  item: Pick<LineHoursItem, 'name' | 'type' | 'date' | 'po_status'>,
  events: MatchableEvent[],
  _now: Date
): PoStatusResult {
  if (item.type === 'Current') {
    return { status: 'confirmed', effectiveArrival: null };
  }
  if (item.type === 'Scrape') {
    // A Scrape with "Arrival unknown" ticked (no date) is NOT confirmed — show it as unknown.
    if (!item.date) return { status: 'tentative', effectiveArrival: null, arrivalUnknown: true };
    return { status: 'confirmed', effectiveArrival: null };
  }

  const ev = matchEvent(item, events);

  // A manual override always wins — over the calendar match AND the no-date rule below.
  if (item.po_status === 'confirmed') {
    return {
      status: 'confirmed',
      event: ev ?? undefined,
      effectiveArrival: item.date ? new Date(item.date) : null,
      manual: true,
    };
  }
  if (item.po_status === 'tentative') {
    return { status: 'tentative', event: ev ?? undefined, effectiveArrival: null, manual: true };
  }

  // Arrival unknown (no date at all) is a deliberate "we don't know yet" state the vendor/owner
  // set on purpose — the calendar must never confirm it or hand it a date/time, even if some old
  // or unrelated event happens to match the PO number.
  if (!item.date) {
    return { status: 'tentative', event: ev ?? undefined, effectiveArrival: null, arrivalUnknown: true };
  }

  if (!ev) {
    return { status: 'tentative', effectiveArrival: null };
  }

  const evDay = dayPartsOf(ev.date);
  const itemDay = laParts(new Date(item.date));
  const dateMismatch =
    itemDay.year !== evDay.year || itemDay.month !== evDay.month || itemDay.day !== evDay.day
      ? fmtMMDD(evDay)
      : undefined;

  if (ev.type === 'ib_tent') {
    return { status: 'tentative', event: ev, effectiveArrival: null, dateMismatch };
  }

  const time = eventTime(ev);
  if (!time) {
    return { status: 'confirmed_tba', event: ev, effectiveArrival: null, dateMismatch };
  }

  const effectiveArrival = laTime(evDay.year, evDay.month, evDay.day, time.h, time.m);
  return { status: 'confirmed', event: ev, effectiveArrival, dateMismatch };
}
