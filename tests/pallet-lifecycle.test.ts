import { describe, it, expect } from 'vitest';
import {
  floorPalletSum,
  committedPalletSum,
  floorOccupancy,
  mergePallets,
  arcKey,
} from '../lib/pallet';

type TestCompleted = { ship: string; arc: string; shipped?: boolean };
const fiveCompleted = (): TestCompleted[] => [
  { ship: 'Storm', arc: 'AVP1' }, // 10
  { ship: 'Storm', arc: 'FTW1' }, // 12
  { ship: 'She-Ra', arc: 'SCK4' }, // 8
  { ship: 'She-Ra', arc: 'MDW2' }, // 15
  { ship: 'Thanos', arc: 'FWA4' }, // 5
]; // total 50

const fivePallets = () => ({
  'Storm|AVP1': 10,
  'Storm|FTW1': 12,
  'She-Ra|SCK4': 8,
  'She-Ra|MDW2': 15,
  'Thanos|FWA4': 5,
});

describe('three-state pallet math', () => {
  it('5 completed, none shipped, none on trucks → floorPalletSum = sum of all five', () => {
    expect(floorPalletSum(fiveCompleted(), fivePallets(), [])).toBe(50);
    expect(committedPalletSum(fiveCompleted(), fivePallets(), [])).toBe(0);
    expect(floorOccupancy(fiveCompleted(), fivePallets(), [])).toBe(50);
  });

  it('one assigned to an unshipped truck → floor excludes it, committed includes it, occupancy still 50', () => {
    const events = [{ truckArcs: ['Storm|AVP1'], shipped: false }]; // 10 committed
    expect(floorPalletSum(fiveCompleted(), fivePallets(), events)).toBe(40);
    expect(committedPalletSum(fiveCompleted(), fivePallets(), events)).toBe(10);
    expect(floorOccupancy(fiveCompleted(), fivePallets(), events)).toBe(50);
  });

  it('one shipped → drops out of both floor and committed', () => {
    const completed = fiveCompleted();
    completed[0].shipped = true; // Storm|AVP1 shipped
    const events = [{ truckArcs: ['Storm|AVP1'], shipped: false }];
    expect(floorPalletSum(completed, fivePallets(), events)).toBe(40);   // 50-10
    expect(committedPalletSum(completed, fivePallets(), events)).toBe(0); // shipped excluded
    expect(floorOccupancy(completed, fivePallets(), events)).toBe(40);
  });

  it('ARC arcKey collision after rename (merge case) → pallets sum onto new key, old key deleted', () => {
    const pal: Record<string, number> = {
      'She-Ra|SCK4': 8,
      'She-Ra|SCK4-OLD': 3, // pretend this row is being renamed onto the existing key
    };
    mergePallets(pal, 'She-Ra|SCK4-OLD', 'She-Ra|SCK4');
    expect(pal['She-Ra|SCK4']).toBe(11);
    expect(pal['She-Ra|SCK4-OLD']).toBeUndefined();
  });

  it('arcKey trims whitespace on ship and arc', () => {
    expect(arcKey('  Storm  ', '  AVP1  ')).toBe('Storm|AVP1');
  });
});
