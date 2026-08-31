// Three-state pallet math — extracted from the prototype for unit testing.
// Available (at dock) = built ARCs not shipped, not committed to a truck.
// Committed = built ARCs assigned to an unshipped truck (still on floor, spoken for).
// Floor occupancy = available + committed.

export interface CompletedItem {
  ship: string;
  arc: string;
  shipped?: boolean;
}

export interface TruckEvent {
  truckArcs?: string[];
  shipped?: boolean;
}

export function arcKey(ship: string, arc: string): string {
  return `${(ship || '').trim()}|${(arc || '').trim()}`;
}

export function assignedToTruck(ship: string, arc: string, events: TruckEvent[]): boolean {
  const k = arcKey(ship, arc);
  return events.some(
    (e) => Array.isArray(e.truckArcs) && e.truckArcs.includes(k) && !e.shipped,
  );
}

export function floorPalletSum(
  completed: CompletedItem[],
  arcPallets: Record<string, number>,
  events: TruckEvent[],
): number {
  const counted = new Set<string>();
  let sum = 0;
  completed
    .filter((c) => !c.shipped)
    .forEach((c) => {
      const k = arcKey(c.ship, c.arc);
      if (counted.has(k)) return;
      if (assignedToTruck(c.ship, c.arc, events)) return;
      counted.add(k);
      sum += arcPallets[k] || 0;
    });
  return Math.round(sum * 100) / 100;
}

export function committedPalletSum(
  completed: CompletedItem[],
  arcPallets: Record<string, number>,
  events: TruckEvent[],
): number {
  const counted = new Set<string>();
  let sum = 0;
  completed
    .filter((c) => !c.shipped)
    .forEach((c) => {
      const k = arcKey(c.ship, c.arc);
      if (counted.has(k)) return;
      if (!assignedToTruck(c.ship, c.arc, events)) return;
      counted.add(k);
      sum += arcPallets[k] || 0;
    });
  return Math.round(sum * 100) / 100;
}

export function floorOccupancy(
  completed: CompletedItem[],
  arcPallets: Record<string, number>,
  events: TruckEvent[],
): number {
  return (
    Math.round(
      (floorPalletSum(completed, arcPallets, events) +
        committedPalletSum(completed, arcPallets, events)) *
        100,
    ) / 100
  );
}

/**
 * The prototype's rename-migration path: when the user renames a ship/ARC and
 * the new (ship,arc) key collides with an existing entry, pallets must be
 * summed onto the new key and the old key removed. Mutates `arcPallets`.
 */
export function mergePallets(
  arcPallets: Record<string, number>,
  oldKey: string,
  newKey: string,
): void {
  if (arcPallets[oldKey] != null) {
    arcPallets[newKey] = (arcPallets[newKey] || 0) + arcPallets[oldKey];
    if (newKey !== oldKey) delete arcPallets[oldKey];
  }
}
