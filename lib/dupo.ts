// Pure logic for flagging a PO that's on both the main ARC calendar (as an inbound event) and in
// 3PL Inbound (tpl_inbound) at the same time — see docs/TASK.md for the rules this encodes. A PO
// is supposed to land at ARC (calendar) OR a 3PL (tpl_inbound), never both; when it's on both,
// someone put it in the wrong place. No DOM, no Supabase — only reads events/items passed in.
import { extractPoNumbers } from './poconfirm';
import { displayReceived } from './tplinbound';
import type { TplReceivedInput } from './tplinbound';

export interface DupoEvent {
  type: string;
  date: string;
  po?: string | null;
  ship?: string | null;
}

export interface DupoTplItem extends TplReceivedInput {
  po: string;
  arrivalDate?: string | null;
  locationCode?: string | null;
}

export interface DuplicatePo<E extends DupoEvent, T extends DupoTplItem> {
  po: string;
  events: E[];
  tplItems: T[];
}

function isCalendarInboundType(type: string): boolean {
  return type === 'inbound' || type === 'ib_tent';
}

function eventPoNumbers(ev: DupoEvent): number[] {
  const nums = new Set<number>();
  extractPoNumbers(ev.po).numbers.forEach((n) => nums.add(n));
  extractPoNumbers(ev.ship).numbers.forEach((n) => nums.add(n));
  return Array.from(nums);
}

/** tpl_inbound POs are matched purely on digits — brand/punctuation never matters (TASK.md). */
export function tplPoNumber(po: string | null | undefined): number | null {
  const digits = (po || '').replace(/\D+/g, '');
  return digits ? parseInt(digits, 10) : null;
}

/**
 * One entry per PO number that appears both as a calendar `inbound`/`ib_tent` event (matched on
 * `po` or `ship`, brand ignored because Neato PO numbers are unique across brands) and as a
 * non-received tpl_inbound row. A different date on each side still counts as a duplicate — only
 * the PO number matters.
 */
export function findDuplicatePos<E extends DupoEvent, T extends DupoTplItem>(
  events: readonly E[],
  tplItems: readonly T[]
): DuplicatePo<E, T>[] {
  const eventsByNumber = new Map<number, E[]>();
  for (const ev of events) {
    if (!isCalendarInboundType(ev.type)) continue;
    for (const n of eventPoNumbers(ev)) {
      let arr = eventsByNumber.get(n);
      if (!arr) { arr = []; eventsByNumber.set(n, arr); }
      arr.push(ev);
    }
  }

  const tplByNumber = new Map<number, T[]>();
  for (const it of tplItems) {
    if (displayReceived(it)) continue;
    const n = tplPoNumber(it.po);
    if (n == null) continue;
    let arr = tplByNumber.get(n);
    if (!arr) { arr = []; tplByNumber.set(n, arr); }
    arr.push(it);
  }

  const result: DuplicatePo<E, T>[] = [];
  for (const [n, evs] of eventsByNumber) {
    const tplMatches = tplByNumber.get(n);
    if (tplMatches && tplMatches.length) {
      result.push({ po: String(n), events: evs, tplItems: tplMatches });
    }
  }
  return result.sort((a, b) => Number(a.po) - Number(b.po));
}

// ----- Display text (still pure — no DOM) -----------------------------------------------------

function formatMMDD(dateStr: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr || '');
  if (!m) return dateStr || '';
  return `${Number(m[2])}/${Number(m[3])}`;
}

function eventLabel(ev: DupoEvent): string {
  return (ev.po && ev.po.trim()) || (ev.ship && ev.ship.trim()) || '';
}

export function describeEvents<E extends DupoEvent>(events: readonly E[]): string {
  return events.map((ev) => `${formatMMDD(ev.date)} "${eventLabel(ev)}"`).join(', ');
}

export interface DupoLocation {
  code: string;
  name: string;
}

export function describeTplItems<T extends DupoTplItem>(
  items: readonly T[],
  locations: readonly DupoLocation[]
): string {
  return items
    .map((it) => {
      const loc = locations.find((l) => l.code === it.locationCode);
      const where = loc ? loc.name : it.locationCode || 'Unassigned';
      return `${where} ${formatMMDD(it.arrivalDate)}`.trim();
    })
    .join(', ');
}

/** Tooltip for the ⚠ badge on the calendar event tile. */
export function calendarBadgeTooltip<T extends DupoTplItem>(
  po: string,
  tplItems: readonly T[],
  locations: readonly DupoLocation[]
): string {
  return `PO ${po} is also on 3PL Inbound (${describeTplItems(tplItems, locations)}) — one of these is in the wrong location.`;
}

/** Tooltip for the ⚠ badge on the 3PL chip. */
export function tplBadgeTooltip<E extends DupoEvent>(po: string, events: readonly E[]): string {
  return `PO ${po} is also on the ARC calendar (${describeEvents(events)}) — one of these is in the wrong location.`;
}

/** Warning line shown in the 3PL popup for a duplicated PO. */
export function popupWarningText<E extends DupoEvent>(po: string, events: readonly E[]): string {
  return `⚠ PO ${po} is also on the ARC calendar: ${describeEvents(events)} — one of these is in the wrong location.`;
}

/** Text for the top-of-tab/top-of-calendar banner, or '' when there are no duplicates. */
export function bannerText<E extends DupoEvent, T extends DupoTplItem>(
  entries: readonly DuplicatePo<E, T>[]
): string {
  const n = entries.length;
  if (!n) return '';
  const list = entries.map((e) => e.po).join(', ');
  return `⚠ ${n} PO${n === 1 ? '' : 's'} ${n === 1 ? 'is' : 'are'} on both the ARC calendar and 3PL Inbound: ${list}. Each should be in only one place.`;
}
