// Bid-marker projection — extracted from the prototype's `computeProjection`
// for unit testing. The prototype's internal version is unchanged; this is
// a parameterized, dependency-injected copy with identical semantics.

export interface ProjectionItem {
  finish: Date;
  pallets: number;
}

export interface Projection {
  /** Sum of building pallets whose finish lands inside the window. */
  total: number;
  /** First date the running pallet total strictly exceeds threshold; null if it never does. */
  bidDay: Date | null;
  /** dock + total, rounded to 2 dp. */
  combined: number;
}

export function computeBidProjection(
  dockAvailable: number,
  buildingArcs: ProjectionItem[],
  now: Date,
  threshold: number = 60,
  windowDays: number = 7,
): Projection {
  const windowEnd = new Date(now);
  windowEnd.setDate(windowEnd.getDate() + windowDays);

  const inWin = buildingArcs
    .filter((it) => it.finish <= windowEnd)
    .slice()
    .sort((a, b) => a.finish.getTime() - b.finish.getTime());

  const total = Math.round(inWin.reduce((s, it) => s + it.pallets, 0) * 100) / 100;

  let bidDay: Date | null = null;
  if (dockAvailable > threshold) {
    bidDay = new Date(now);
  } else {
    let running = dockAvailable;
    for (const it of inWin) {
      running += it.pallets;
      if (running > threshold) {
        bidDay = it.finish;
        break;
      }
    }
  }

  return {
    total,
    bidDay,
    combined: Math.round((dockAvailable + total) * 100) / 100,
  };
}
