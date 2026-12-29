import { describe, it, expect } from 'vitest';
import { normPo, extractPoNumbers, parseTitleTime, matchEvent, poStatus, type MatchableEvent } from '../lib/poconfirm';
import { laTime, type LineHoursItem } from '../lib/linehours';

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
    po_status: over.po_status,
    hold_until: over.hold_until,
    hold_reason: over.hold_reason,
  };
}

function ev(over: Partial<MatchableEvent>): MatchableEvent {
  return { type: 'inbound', date: new Date(0).toISOString(), ...over };
}

describe('normPo', () => {
  it('lowercases and strips spaces/punctuation', () => {
    expect(normPo('HS 906')).toBe('hs906');
    expect(normPo('Heartbeat-906!')).toBe('heartbeat906');
    expect(normPo(null)).toBe('');
  });
});

describe('parseTitleTime — real titles from the request', () => {
  const cases: Array<[string, { h: number; m: number } | null]> = [
    ['Libman 915 - 9 AM', { h: 9, m: 0 }],
    ['EA 916 - 11AM', { h: 11, m: 0 }],
    ['Heartbeat 906 -10 AM', { h: 10, m: 0 }],
    ['EA 911 8am', { h: 8, m: 0 }],
    ['KLN 881(8AM)', { h: 8, m: 0 }],
    ['EA 878 (ETA 6am )', { h: 6, m: 0 }],
    ['MTO 879 8 am', { h: 8, m: 0 }],
    ['KLN 872  8am', { h: 8, m: 0 }],
  ];
  for (const [title, expected] of cases) {
    it(`parses "${title}"`, () => {
      expect(parseTitleTime(title)).toEqual(expected);
    });
  }

  it('treats any form of TBA as no time, case-insensitive', () => {
    expect(parseTitleTime('HS 906 TBA')).toBeNull();
    expect(parseTitleTime('HS 906 time tba')).toBeNull();
    expect(parseTitleTime('HS 906 Time TBA')).toBeNull();
  });

  it('returns null when there is no time at all', () => {
    expect(parseTitleTime('HS 906')).toBeNull();
    expect(parseTitleTime('')).toBeNull();
    expect(parseTitleTime(undefined)).toBeNull();
  });

  it('handles noon and midnight correctly', () => {
    expect(parseTitleTime('EA 900 12pm')).toEqual({ h: 12, m: 0 });
    expect(parseTitleTime('EA 900 12am')).toEqual({ h: 0, m: 0 });
  });
});

describe('extractPoNumbers — real titles from the request', () => {
  it('extracts a single PO number and ignores the attached time', () => {
    expect(extractPoNumbers('Libman 915 - 9 AM')).toEqual({ brand: 'Libman', numbers: [915] });
    expect(extractPoNumbers('EA 916 - 11AM')).toEqual({ brand: 'EA', numbers: [916] });
    expect(extractPoNumbers('Heartbeat 906 -10 AM')).toEqual({ brand: 'Heartbeat', numbers: [906] });
    expect(extractPoNumbers('EA 911 8am')).toEqual({ brand: 'EA', numbers: [911] });
    expect(extractPoNumbers('KLN 881(8AM)')).toEqual({ brand: 'KLN', numbers: [881] });
    expect(extractPoNumbers('EA 878 (ETA 6am )')).toEqual({ brand: 'EA', numbers: [878] });
    expect(extractPoNumbers('MTO 879 8 am')).toEqual({ brand: 'MTO', numbers: [879] });
    expect(extractPoNumbers('KLN 872  8am')).toEqual({ brand: 'KLN', numbers: [872] });
  });

  it('does not mistake a bare time for a PO number', () => {
    expect(extractPoNumbers('EA 757 10 AM').numbers).toEqual([757]);
    expect(extractPoNumbers('EA 757 10 AM').numbers).not.toContain(10);
  });

  it('handles comma lists', () => {
    expect(extractPoNumbers('SF 834,712,871')).toEqual({ brand: 'SF', numbers: [834, 712, 871] });
  });

  it('handles ranges, inclusive, in order', () => {
    const { numbers } = extractPoNumbers('SF 883-901');
    expect(numbers[0]).toBe(883);
    expect(numbers[numbers.length - 1]).toBe(901);
    expect(numbers.length).toBe(19);
  });

  it('caps absurd ranges instead of expanding forever', () => {
    const { numbers } = extractPoNumbers('SF 1-99999');
    expect(numbers).toEqual([1, 99999]);
  });

  it('is case and punctuation insensitive for the brand token', () => {
    expect(extractPoNumbers('ea 919').brand).toBe('ea');
    expect(extractPoNumbers('EA   919').numbers).toEqual([919]);
  });
});

describe('matchEvent', () => {
  it('matches on PO number, ignoring case/spaces/punctuation', () => {
    const events = [ev({ type: 'ib_tent', date: laTime(2026, 12, 11, 0, 0).toISOString(), ship: 'EA 919' })];
    const found = matchEvent({ name: 'ea919' }, events);
    expect(found).toBe(events[0]);
  });

  it('reads both the ship and po fields', () => {
    const events = [ev({ type: 'inbound', date: laTime(2026, 12, 4, 0, 0).toISOString(), po: 'EA 919 - 9 AM', ship: undefined })];
    expect(matchEvent({ name: 'EA 919' }, events)).toBe(events[0]);
  });

  it('only counts inbound and ib_tent events', () => {
    const events = [ev({ type: 'shipment', date: new Date(0).toISOString(), ship: 'EA 919' })];
    expect(matchEvent({ name: 'EA 919' }, events)).toBeNull();
  });

  it('uses brand only to break ties, alias-aware (HS <-> Heartbeat)', () => {
    const heartbeat = ev({ type: 'inbound', date: laTime(2026, 12, 4, 0, 0).toISOString(), ship: 'Heartbeat 906 -10 AM' });
    expect(matchEvent({ name: 'HS 906' }, [heartbeat])).toBe(heartbeat);
  });

  it('breaks a tie between two PO-number matches using brand', () => {
    const wrongBrand = ev({ type: 'inbound', date: laTime(2026, 12, 1, 0, 0).toISOString(), ship: 'KLN 906' });
    const rightBrand = ev({ type: 'ib_tent', date: laTime(2026, 12, 2, 0, 0).toISOString(), ship: 'Heartbeat 906' });
    expect(matchEvent({ name: 'HS 906' }, [wrongBrand, rightBrand])).toBe(rightBrand);
  });

  it('takes the latest event when more than one matches', () => {
    const earlier = ev({ type: 'ib_tent', date: laTime(2026, 12, 2, 0, 0).toISOString(), ship: 'EA 919' });
    const later = ev({ type: 'inbound', date: laTime(2026, 12, 11, 0, 0).toISOString(), ship: 'EA 919 - 9 AM' });
    expect(matchEvent({ name: 'EA 919' }, [earlier, later])).toBe(later);
    expect(matchEvent({ name: 'EA 919' }, [later, earlier])).toBe(later);
  });

  it('returns null when nothing matches', () => {
    expect(matchEvent({ name: 'EA 919' }, [ev({ ship: 'SF 910' })])).toBeNull();
  });
});

describe('poStatus — the full status table', () => {
  const now = laTime(2026, 11, 1, 7, 0);

  it('a Scrape with no date (Arrival unknown) is tentative + arrivalUnknown, not confirmed', () => {
    const item = mkItem({ id: 's0', type: 'Scrape', date: null });
    expect(poStatus(item, [], new Date())).toEqual({ status: 'tentative', effectiveArrival: null, arrivalUnknown: true });
  });

  it('dated Scrape items are always confirmed, no event needed', () => {
    const item = mkItem({ id: 's1', type: 'Scrape', date: laTime(2026, 11, 2, 7, 0).toISOString() });
    expect(poStatus(item, [], now)).toEqual({ status: 'confirmed', effectiveArrival: null });
  });

  it('Current items are always confirmed, no event needed', () => {
    const item = mkItem({ id: 'c1', type: 'Current', date: null });
    expect(poStatus(item, [], now)).toEqual({ status: 'confirmed', effectiveArrival: null });
  });

  it('PO with no matching event is tentative', () => {
    const item = mkItem({ id: 'p1', name: 'EA 999', date: laTime(2026, 11, 5, 7, 0).toISOString() });
    const result = poStatus(item, [], now);
    expect(result.status).toBe('tentative');
    expect(result.event).toBeUndefined();
    expect(result.effectiveArrival).toBeNull();
  });

  it('PO matched to an ib_tent event is tentative, keeping the item\'s own date', () => {
    const ownDate = laTime(2026, 11, 5, 7, 0);
    const item = mkItem({ id: 'p2', name: 'SF 910', date: ownDate.toISOString() });
    const events = [ev({ type: 'ib_tent', date: laTime(2026, 11, 30, 0, 0).toISOString(), ship: 'SF 910' })];
    const result = poStatus(item, events, now);
    expect(result.status).toBe('tentative');
    expect(result.event).toBe(events[0]);
    expect(result.effectiveArrival).toBeNull();
    expect(result.dateMismatch).toBe('11/30');
  });

  it('PO matched to an inbound event with a time is confirmed, overriding the item\'s own (mismatched) date', () => {
    const item = mkItem({ id: 'p3', name: 'EA 916', date: laTime(2026, 11, 1, 7, 0).toISOString() });
    const events = [ev({ type: 'inbound', date: laTime(2026, 12, 4, 0, 0).toISOString(), ship: 'EA 916 - 11AM' })];
    const result = poStatus(item, events, now);
    expect(result.status).toBe('confirmed');
    expect(result.event).toBe(events[0]);
    expect(result.effectiveArrival?.getTime()).toBe(laTime(2026, 12, 4, 11, 0).getTime());
  });

  it('arrival unknown: a no-date item is never confirmed by the calendar, even with a matching inbound+time event (HS 906 / Heartbeat 906 10 AM, from the live bug report)', () => {
    const item = mkItem({ id: 'p4', name: 'HS 906', date: null });
    const events = [ev({ type: 'inbound', date: laTime(2026, 12, 4, 0, 0).toISOString(), ship: 'Heartbeat 906 -10 AM' })];
    const result = poStatus(item, events, now);
    expect(result.status).toBe('tentative');
    expect(result.arrivalUnknown).toBe(true);
    expect(result.effectiveArrival).toBeNull();
    expect(result.dateMismatch).toBeUndefined();
    // The matched event is still surfaced (for the "calendar event" link), just never confirms.
    expect(result.event).toBe(events[0]);
  });

  it('PO matched to an inbound event with no time is confirmed_tba, keeping the item\'s own time', () => {
    const ownDate = laTime(2026, 11, 20, 9, 0);
    const item = mkItem({ id: 'p5', name: 'HS 906', date: ownDate.toISOString() });
    const events = [ev({ type: 'inbound', date: laTime(2026, 12, 4, 0, 0).toISOString(), ship: 'Heartbeat 906' })];
    const result = poStatus(item, events, now);
    expect(result.status).toBe('confirmed_tba');
    expect(result.effectiveArrival).toBeNull();
    expect(result.dateMismatch).toBe('12/04');
  });

  it('a "TBA" title on an inbound event is confirmed_tba too', () => {
    const item = mkItem({ id: 'p6', name: 'EA 878', date: laTime(2026, 12, 1, 9, 0).toISOString() });
    const events = [ev({ type: 'inbound', date: laTime(2026, 12, 1, 0, 0).toISOString(), ship: 'EA 878 time TBA' })];
    const result = poStatus(item, events, now);
    expect(result.status).toBe('confirmed_tba');
  });

  it('reads a plain "YYYY-MM-DD" event date (the real calendar\'s format) as that LA day, not a UTC instant shifted a day back', () => {
    const item = mkItem({ id: 'p8', name: 'EA 916', date: laTime(2026, 12, 4, 7, 0).toISOString() });
    const events: MatchableEvent[] = [{ type: 'inbound', date: '2026-12-04', ship: 'EA 916 - 11AM' }];
    const result = poStatus(item, events, now);
    expect(result.status).toBe('confirmed');
    expect(result.effectiveArrival?.getTime()).toBe(laTime(2026, 12, 4, 11, 0).getTime());
  });

  it('flags a date mismatch between the item and a matched event even when confirmed', () => {
    const item = mkItem({ id: 'p7', name: 'EA 916', date: laTime(2026, 11, 1, 7, 0).toISOString() });
    const events = [ev({ type: 'inbound', date: laTime(2026, 12, 4, 0, 0).toISOString(), ship: 'EA 916 - 11AM' })];
    const result = poStatus(item, events, now);
    expect(result.dateMismatch).toBe('12/04');
  });

  it('flags a date mismatch even when the item\'s date was last written by the calendar (e.g. a stale tab wrote an older date afterward)', () => {
    const item = mkItem({
      id: 'p9',
      name: 'EA 916',
      date: laTime(2026, 11, 1, 7, 0).toISOString(),
      updatedBy: 'Calendar',
    });
    const events = [ev({ type: 'inbound', date: laTime(2026, 12, 4, 0, 0).toISOString(), ship: 'EA 916 - 11AM' })];
    const result = poStatus(item, events, now);
    expect(result.dateMismatch).toBe('12/04');
  });
});

describe('poStatus — manual po_status override (always beats the calendar and the no-date rule)', () => {
  const now = laTime(2026, 11, 1, 7, 0);

  it('po_status "confirmed" on an ib_tent match is confirmed (manual), using the item\'s own date/time', () => {
    const ownDate = laTime(2026, 11, 5, 9, 0);
    const item = mkItem({ id: 'm1', name: 'SF 910', date: ownDate.toISOString(), po_status: 'confirmed' });
    const events = [ev({ type: 'ib_tent', date: laTime(2026, 11, 30, 0, 0).toISOString(), ship: 'SF 910' })];
    const result = poStatus(item, events, now);
    expect(result.status).toBe('confirmed');
    expect(result.manual).toBe(true);
    expect(result.effectiveArrival?.getTime()).toBe(ownDate.getTime());
    expect(result.event).toBe(events[0]);
    // Manual overrides never surface a mismatch note — the item's own date is the point.
    expect(result.dateMismatch).toBeUndefined();
  });

  it('po_status "tentative" on an inbound+time match is tentative (manual), ignoring the calendar time', () => {
    const item = mkItem({ id: 'm2', name: 'EA 916', date: laTime(2026, 12, 4, 7, 0).toISOString(), po_status: 'tentative' });
    const events = [ev({ type: 'inbound', date: laTime(2026, 12, 4, 0, 0).toISOString(), ship: 'EA 916 - 11AM' })];
    const result = poStatus(item, events, now);
    expect(result.status).toBe('tentative');
    expect(result.manual).toBe(true);
    expect(result.effectiveArrival).toBeNull();
  });

  it('po_status "confirmed" with no date at all still beats the no-date rule, but has no effective arrival', () => {
    const item = mkItem({ id: 'm3', name: 'HS 906', date: null, po_status: 'confirmed' });
    const events = [ev({ type: 'inbound', date: laTime(2026, 12, 4, 0, 0).toISOString(), ship: 'Heartbeat 906 -10 AM' })];
    const result = poStatus(item, events, now);
    expect(result.status).toBe('confirmed');
    expect(result.manual).toBe(true);
    expect(result.effectiveArrival).toBeNull();
  });
});

describe('poStatus — hold_until never affects status (auto or manual)', () => {
  const now = laTime(2026, 11, 1, 7, 0);

  it('a calendar-derived status with a hold set is unchanged by the hold', () => {
    const ownDate = laTime(2026, 11, 5, 9, 0);
    const withoutHold = mkItem({ id: 'hs1', name: 'SF 910', date: ownDate.toISOString() });
    const withHold = mkItem({
      id: 'hs2', name: 'SF 910', date: ownDate.toISOString(),
      hold_until: laTime(2026, 11, 20, 7, 0).toISOString(), hold_reason: 'listings not live',
    });
    const events = [ev({ type: 'ib_tent', date: laTime(2026, 11, 30, 0, 0).toISOString(), ship: 'SF 910' })];
    const a = poStatus(withoutHold, events, now);
    const b = poStatus(withHold, events, now);
    expect(b.status).toBe(a.status);
    expect(b.effectiveArrival?.getTime()).toBe(a.effectiveArrival?.getTime());
  });

  it('a manual po_status override with a hold set is unaffected by the hold', () => {
    const item = mkItem({
      id: 'hs3', name: 'EA 916', date: laTime(2026, 12, 4, 7, 0).toISOString(), po_status: 'confirmed',
      hold_until: laTime(2026, 12, 10, 7, 0).toISOString(),
    });
    const result = poStatus(item, [], now);
    expect(result.status).toBe('confirmed');
    expect(result.manual).toBe(true);
  });
});
