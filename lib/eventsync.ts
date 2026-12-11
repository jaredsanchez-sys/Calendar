// Pure write-through logic: calendar PO event date/type changes -> Line Hours incoming date.
// No DOM, no Supabase — only reads events and items passed in, returns a plan to apply.
import { laParts, laTime } from './linehours';
import type { LineHoursItem } from './linehours';
import { matchEvent, parseTitleTime, dayPartsOf, type MatchableEvent } from './poconfirm';

export interface DateWriteThroughUpdate {
  item: LineHoursItem;
  date: string;
}

function eventTime(ev: MatchableEvent): { h: number; m: number } | null {
  for (const field of [ev.po, ev.ship]) {
    if (!field || !field.trim()) continue;
    const t = parseTitleTime(field);
    if (t) return t;
  }
  return null;
}

// Only a plain "brand + PO" item name may be moved by the calendar (e.g. "Illy 921", "HS 906",
// "SF 834,712,871", "SF 883-901", "Chica (EA 916)"). From the first PO number to the end of the
// name only digits, separators (, - / space) and a closing ")" are allowed — no letters. Rows like
// "Libman 915 Upload Day 1A (Oversize)" or "EA 919 Std" are upload/working rows, not arrivals.
export function isPlainPoName(name: string): boolean {
  const s = name || '';
  const i = s.search(/[0-9]/);
  if (i < 0) return false;
  return /^[0-9,\-\/\s)]*$/.test(s.slice(i));
}

function isWriteThroughType(t: string | null | undefined): boolean {
  return t === 'inbound' || t === 'ib_tent';
}

/**
 * Decides which Line Hours items should have their date updated because a calendar PO event's
 * date or type changed, and what the new date should be. Pure — callers apply the result.
 *
 * `before` is the event's prior state (null on create). Fires only when `after` is inbound/ib_tent
 * AND the date or type actually changed vs `before` — a create, or an edit that changes neither,
 * never fires.
 */
export function planDateWriteThrough(
  before: MatchableEvent | null,
  after: MatchableEvent,
  items: LineHoursItem[],
  _now: Date
): DateWriteThroughUpdate[] {
  if (!before) return [];
  if (!isWriteThroughType(after.type)) return [];
  if (before.date === after.date && before.type === after.type) return [];

  const evDay = dayPartsOf(after.date);
  const time = after.type === 'inbound' ? eventTime(after) : null;

  return items
    .filter(it => it.type === 'PO' && isPlainPoName(it.name))
    .filter(it => matchEvent(it, [after]) === after)
    .map(it => {
      let hour: number;
      let minute: number;
      if (time) {
        hour = time.h;
        minute = time.m;
      } else if (it.date) {
        const existing = laParts(new Date(it.date));
        hour = existing.hour;
        minute = existing.minute;
      } else {
        hour = 7;
        minute = 0;
      }
      const newDate = laTime(evDay.year, evDay.month, evDay.day, hour, minute).toISOString();
      return { item: it, date: newDate };
    })
    .filter(u => u.item.date !== u.date);
}
