import { describe, it, expect } from 'vitest';
import { planDateWriteThrough, isPlainPoName } from '../lib/eventsync';
import { laTime, laParts, type LineHoursItem } from '../lib/linehours';
import type { MatchableEvent } from '../lib/poconfirm';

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
  return { type: 'inbound', date: '2026-11-18', ...over };
}

const now = laTime(2026, 11, 1, 7, 0);

describe('planDateWriteThrough', () => {
  it('ib_tent date change keeps the item\'s existing time of day', () => {
    const item = mkItem({ id: 'p1', name: 'EA 916', date: laTime(2026, 11, 1, 9, 30).toISOString() });
    const before = ev({ type: 'ib_tent', date: '2026-11-10', ship: 'EA 916' });
    const after = ev({ type: 'ib_tent', date: '2026-11-18', ship: 'EA 916' });
    const [update] = planDateWriteThrough(before, after, [item], now);
    expect(update.item).toBe(item);
    const p = laParts(new Date(update.date));
    expect([p.year, p.month, p.day, p.hour, p.minute]).toEqual([2026, 11, 18, 9, 30]);
  });

  it('ib_tent with an undated item defaults to 7:00 AM PT', () => {
    const item = mkItem({ id: 'p2', name: 'EA 916', date: null });
    const before = ev({ type: 'ib_tent', date: '2026-11-10', ship: 'EA 916' });
    const after = ev({ type: 'ib_tent', date: '2026-11-18', ship: 'EA 916' });
    const [update] = planDateWriteThrough(before, after, [item], now);
    const p = laParts(new Date(update.date));
    expect([p.year, p.month, p.day, p.hour, p.minute]).toEqual([2026, 11, 18, 7, 0]);
  });

  it('inbound with a parsed title time sets the event day at that time, PT', () => {
    const item = mkItem({ id: 'p3', name: 'EA 919', date: laTime(2026, 11, 1, 7, 0).toISOString() });
    const before = ev({ type: 'inbound', date: '2026-11-10', ship: 'EA 919 - 9 AM' });
    const after = ev({ type: 'inbound', date: '2026-11-20', ship: 'EA 919 - 9 AM' });
    const [update] = planDateWriteThrough(before, after, [item], now);
    const p = laParts(new Date(update.date));
    expect([p.year, p.month, p.day, p.hour, p.minute]).toEqual([2026, 11, 20, 9, 0]);
  });

  it('inbound with no time / TBA keeps the item\'s existing time', () => {
    const item = mkItem({ id: 'p4', name: 'EA 878', date: laTime(2026, 11, 1, 14, 0).toISOString() });
    const before = ev({ type: 'inbound', date: '2026-11-10', ship: 'EA 878 TBA' });
    const after = ev({ type: 'inbound', date: '2026-11-22', ship: 'EA 878 TBA' });
    const [update] = planDateWriteThrough(before, after, [item], now);
    const p = laParts(new Date(update.date));
    expect([p.year, p.month, p.day, p.hour, p.minute]).toEqual([2026, 11, 22, 14, 0]);
  });

  it('an arrival-unknown item (no date) gets a date, clearing unknown', () => {
    const item = mkItem({ id: 'p5', name: 'EA 878', date: null });
    const before = ev({ type: 'inbound', date: '2026-11-10', ship: 'EA 878 TBA' });
    const after = ev({ type: 'inbound', date: '2026-11-22', ship: 'EA 878 TBA' });
    const [update] = planDateWriteThrough(before, after, [item], now);
    expect(update).toBeTruthy();
    const p = laParts(new Date(update.date));
    expect([p.year, p.month, p.day, p.hour, p.minute]).toEqual([2026, 11, 22, 7, 0]);
  });

  it('no matching item returns an empty plan', () => {
    const item = mkItem({ id: 'p6', name: 'EA 999', date: laTime(2026, 11, 1, 7, 0).toISOString() });
    const before = ev({ type: 'inbound', date: '2026-11-10', ship: 'EA 916' });
    const after = ev({ type: 'inbound', date: '2026-11-22', ship: 'EA 916' });
    expect(planDateWriteThrough(before, after, [item], now)).toEqual([]);
  });

  it('never touches Scrape or Current items even if the name happens to overlap', () => {
    const scrape = mkItem({ id: 's1', type: 'Scrape', name: 'EA 916', date: laTime(2026, 11, 1, 7, 0).toISOString() });
    const current = mkItem({ id: 'c1', type: 'Current', name: 'EA 916', date: laTime(2026, 11, 1, 7, 0).toISOString() });
    const before = ev({ type: 'inbound', date: '2026-11-10', ship: 'EA 916' });
    const after = ev({ type: 'inbound', date: '2026-11-22', ship: 'EA 916' });
    expect(planDateWriteThrough(before, after, [scrape, current], now)).toEqual([]);
  });

  it('updates every matching item when an event matches more than one', () => {
    const a = mkItem({ id: 'p7a', name: 'Illy 921', date: laTime(2026, 11, 1, 7, 0).toISOString() });
    const b = mkItem({ id: 'p7b', name: 'Illy 922', date: laTime(2026, 11, 1, 7, 0).toISOString() });
    const before = ev({ type: 'inbound', date: '2026-11-10', ship: 'Illy 921-922' });
    const after = ev({ type: 'inbound', date: '2026-11-25', ship: 'Illy 921-922' });
    const updates = planDateWriteThrough(before, after, [a, b], now);
    expect(updates.map(u => u.item.id).sort()).toEqual(['p7a', 'p7b']);
  });

  it('matches a comma/range list ("922-923" or "922, 923")', () => {
    const b = mkItem({ id: 'p8b', name: 'Illy 922', date: laTime(2026, 11, 1, 7, 0).toISOString() });
    const c = mkItem({ id: 'p8c', name: 'Illy 923', date: laTime(2026, 11, 1, 7, 0).toISOString() });
    const before = ev({ type: 'inbound', date: '2026-11-10', ship: 'Illy 922, 923' });
    const after = ev({ type: 'inbound', date: '2026-11-25', ship: 'Illy 922, 923' });
    const updates = planDateWriteThrough(before, after, [b, c], now);
    expect(updates.map(u => u.item.id).sort()).toEqual(['p8b', 'p8c']);
  });

  it('a create (before === null) never fires', () => {
    const item = mkItem({ id: 'p9', name: 'EA 916', date: laTime(2026, 11, 1, 7, 0).toISOString() });
    const after = ev({ type: 'inbound', date: '2026-11-22', ship: 'EA 916' });
    expect(planDateWriteThrough(null, after, [item], now)).toEqual([]);
  });

  it('an edit that changes neither date nor type never fires', () => {
    const item = mkItem({ id: 'p10', name: 'EA 916', date: laTime(2026, 11, 1, 7, 0).toISOString() });
    const before = ev({ type: 'inbound', date: '2026-11-10', ship: 'EA 916 - 9 AM' });
    const after = ev({ type: 'inbound', date: '2026-11-10', ship: 'EA 916 - 9 AM (revised PO text)' });
    expect(planDateWriteThrough(before, after, [item], now)).toEqual([]);
  });

  it('a type change (ib_tent -> inbound) on the same day fires and sets the new time', () => {
    const item = mkItem({ id: 'p11', name: 'EA 916', date: laTime(2026, 11, 10, 7, 0).toISOString() });
    const before = ev({ type: 'ib_tent', date: '2026-11-10', ship: 'EA 916' });
    const after = ev({ type: 'inbound', date: '2026-11-10', ship: 'EA 916 - 9 AM' });
    const [update] = planDateWriteThrough(before, after, [item], now);
    expect(update).toBeTruthy();
    const p = laParts(new Date(update.date));
    expect([p.year, p.month, p.day, p.hour, p.minute]).toEqual([2026, 11, 10, 9, 0]);
  });

  it('never changes hours or po_status — the plan only carries item + date', () => {
    const item = mkItem({ id: 'p12', name: 'EA 916', date: laTime(2026, 11, 1, 7, 0).toISOString(), hours: { 1: 5, 2: 3 }, po_status: 'tentative' });
    const before = ev({ type: 'inbound', date: '2026-11-10', ship: 'EA 916' });
    const after = ev({ type: 'inbound', date: '2026-11-22', ship: 'EA 916' });
    const [update] = planDateWriteThrough(before, after, [item], now);
    expect(Object.keys(update).sort()).toEqual(['date', 'item']);
    expect(update.item.hours).toEqual({ 1: 5, 2: 3 });
    expect(update.item.po_status).toBe('tentative');
  });

  it('leaves hold_until/hold_reason untouched — the plan only ever carries item + date', () => {
    const item = mkItem({
      id: 'p14', name: 'Libman 915', date: laTime(2026, 11, 1, 7, 0).toISOString(),
      hold_until: laTime(2026, 11, 5, 7, 0).toISOString(), hold_reason: 'listings not live',
    });
    const before = ev({ type: 'inbound', date: '2026-11-10', ship: 'Libman 915' });
    const after = ev({ type: 'inbound', date: '2026-11-22', ship: 'Libman 915' });
    const [update] = planDateWriteThrough(before, after, [item], now);
    expect(Object.keys(update).sort()).toEqual(['date', 'item']);
    expect(update.item.hold_until).toBe(item.hold_until);
    expect(update.item.hold_reason).toBe(item.hold_reason);
  });

  it('skips an item whose computed date already equals its current date', () => {
    const item = mkItem({ id: 'p13', name: 'EA 916', date: laTime(2026, 11, 22, 9, 0).toISOString() });
    const before = ev({ type: 'inbound', date: '2026-11-10', ship: 'EA 916 - 9 AM' });
    const after = ev({ type: 'inbound', date: '2026-11-22', ship: 'EA 916 - 9 AM' });
    expect(planDateWriteThrough(before, after, [item], now)).toEqual([]);
  });
});

describe('exact brand + PO names only', () => {
  it('isPlainPoName accepts plain PO names and rejects upload-day rows', () => {
    for (const n of ['Illy 921', 'HS 906', 'EA 919', 'SF 834,712,871', 'SF 883-901', 'Chica (EA 916)', 'Libman 915', 'Illy 922/923'])
      expect(isPlainPoName(n)).toBe(true);
    for (const n of ['Libman 915 Upload Day 1A (Oversize)', 'Libman 915 Upload Day 1 (Std)', 'Libman 915 Day 2', 'EA 919 Std', 'Illy 921 OS', 'Scrape', ''])
      expect(isPlainPoName(n)).toBe(false);
  });
  it('moving the Libman 915 event updates "Libman 915" but skips its Upload Day rows', () => {
    const d = laTime(2026, 12, 11, 15, 37).toISOString();
    const items = [
      mkItem({ id: 'plain', name: 'Libman 915', date: d }),
      mkItem({ id: 'os', name: 'Libman 915 Upload Day 1A (Oversize)', date: d }),
      mkItem({ id: 'std', name: 'Libman 915 Upload Day 1 (Std)', date: d }),
    ];
    const before = { type: 'inbound', date: '2026-12-07', ship: 'Libman 915 - 9 AM', po: '' } as MatchableEvent;
    const after = { ...before, date: '2026-12-09' } as MatchableEvent;
    const ids = planDateWriteThrough(before, after, items, new Date()).map(u => u.item.id);
    expect(ids).toEqual(['plain']);
  });
});
