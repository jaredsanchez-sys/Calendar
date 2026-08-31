import { describe, it, expect } from 'vitest';
import { computeBidProjection } from '../lib/projection';
import { floorPalletSum } from '../lib/pallet';

const day = (n: number) => {
  // Anchor "now" at Mon Jan 5 2026 12:00 for deterministic windowing.
  const d = new Date(2026, 0, 5, 12, 0, 0, 0);
  d.setDate(d.getDate() + n);
  return d;
};

describe('computeBidProjection', () => {
  it('0 available, 0 building → no bidDay', () => {
    const r = computeBidProjection(0, [], day(0));
    expect(r.bidDay).toBeNull();
    expect(r.total).toBe(0);
    expect(r.combined).toBe(0);
  });

  it('65 available (>60), nothing building → bidDay = today', () => {
    const now = day(0);
    const r = computeBidProjection(65, [], now);
    expect(r.bidDay).not.toBeNull();
    expect(r.bidDay!.getTime()).toBe(now.getTime());
  });

  it('30 available + 30 finishing Friday → no bidDay (running total 60, NOT > 60)', () => {
    // strict > threshold: 60 is not a bid.
    const r = computeBidProjection(30, [{ finish: day(4), pallets: 30 }], day(0));
    expect(r.bidDay).toBeNull();
    expect(r.total).toBe(30);
    expect(r.combined).toBe(60);
  });

  it('30 available + 31 finishing Friday → bidDay = Friday (running total 61, > 60)', () => {
    const friday = day(4);
    const r = computeBidProjection(30, [{ finish: friday, pallets: 31 }], day(0));
    expect(r.bidDay).not.toBeNull();
    expect(r.bidDay!.getTime()).toBe(friday.getTime());
  });

  it('60 available + 1 finishing in 8 days → no bidDay (outside 7-day window)', () => {
    const r = computeBidProjection(60, [{ finish: day(8), pallets: 1 }], day(0));
    expect(r.bidDay).toBeNull();
    expect(r.total).toBe(0); // outside window — not counted
    expect(r.combined).toBe(60);
  });

  it('committed pallets are NOT counted in dockAvailable (via floorPalletSum)', () => {
    // Five ARCs total, one on an unshipped truck → floorPalletSum (dock available)
    // excludes the committed one. Pass that into computeBidProjection.
    const completed = [
      { ship: 'A', arc: '1' }, // 20
      { ship: 'B', arc: '2' }, // 18
      { ship: 'C', arc: '3' }, // 12
      { ship: 'D', arc: '4' }, // 8
      { ship: 'E', arc: '5' }, // 5  ← on a truck (committed)
    ];
    const arcPallets = { 'A|1': 20, 'B|2': 18, 'C|3': 12, 'D|4': 8, 'E|5': 5 };
    const events = [{ truckArcs: ['E|5'], shipped: false }];
    const dock = floorPalletSum(completed, arcPallets, events);
    expect(dock).toBe(58); // 20+18+12+8 (E|5 committed → excluded)

    const r = computeBidProjection(dock, [], day(0));
    expect(r.bidDay).toBeNull(); // 58 is not over 60
    // Sanity: if we'd included the committed 5, we'd be at 63 → would trigger.
  });
});
