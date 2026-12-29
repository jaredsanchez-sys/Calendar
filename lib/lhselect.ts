// Pure logic for the Line Hours work list's drag-to-select hour tiles + Excel-style Sum bar.
// No DOM, no Supabase — lib/prototype.ts wires this to the tile grid and the sum bar text.

export type Line = 1 | 2 | 3 | 4;
export const LINES: Line[] = [1, 2, 3, 4];

export interface TileCoord {
  itemId: string;
  line: Line;
}

/** A tile's identity as a plain string, so it can live in a Set and survive JSON-free comparison. */
export type SelKey = string;

export function tileKey(itemId: string, line: Line): SelKey {
  return `${itemId}:${line}`;
}

export function parseTileKey(key: SelKey): TileCoord {
  const idx = key.lastIndexOf(':');
  return { itemId: key.slice(0, idx), line: Number(key.slice(idx + 1)) as Line };
}

/**
 * All tile keys in the rectangle spanning `a` and `b`, inclusive — rows ordered by their
 * position in `rowOrder` (the on-screen row order), columns ordered by line number (1-4,
 * always left to right). If either endpoint's row isn't in `rowOrder` (e.g. it was removed
 * by an edit mid-drag), falls back to just `a` so the selection never throws or grows unbounded.
 */
export function rectKeys(rowOrder: string[], a: TileCoord, b: TileCoord): SelKey[] {
  const ai = rowOrder.indexOf(a.itemId);
  const bi = rowOrder.indexOf(b.itemId);
  if (ai === -1 || bi === -1) return [tileKey(a.itemId, a.line)];
  const rowLo = Math.min(ai, bi), rowHi = Math.max(ai, bi);
  const colLo = Math.min(a.line, b.line), colHi = Math.max(a.line, b.line);
  const keys: SelKey[] = [];
  for (let r = rowLo; r <= rowHi; r++) {
    for (let l = colLo; l <= colHi; l++) keys.push(tileKey(rowOrder[r], l as Line));
  }
  return keys;
}

/** Cmd/Ctrl-click: flips one tile's membership, leaving the rest of the selection untouched. */
export function toggleKey(sel: ReadonlySet<SelKey>, key: SelKey): Set<SelKey> {
  const next = new Set(sel);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

/** Drops any key not present in `existing` — used after a re-render to forget deleted tiles. */
export function pruneSelection(sel: ReadonlySet<SelKey>, existing: ReadonlySet<SelKey>): Set<SelKey> {
  const next = new Set<SelKey>();
  for (const k of sel) if (existing.has(k)) next.add(k);
  return next;
}

export interface TileValue {
  /** The hours shown on the tile; 0 for a "–" (no hours) tile. */
  hours: number;
  done: boolean;
}

export interface SelectionSummary {
  /** Sum of hours over selected, non-done tiles, rounded to 1 decimal. */
  sum: number;
  /** Count of selected, non-done tiles that have hours > 0. */
  count: number;
  /** sum / count, rounded to 1 decimal; 0 when count is 0. */
  avg: number;
  /** Per-line sum (non-done tiles), present only when the selection spans more than one line. */
  byLine: Partial<Record<Line, number>>;
  /** Number of selected tiles that are marked Done — excluded from sum/count/avg. */
  doneCount: number;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Sum/count/avg/breakdown math for the Sum bar. `lookup` resolves a key to its tile's current
 * hours/done state; a key with no match (e.g. a tile that no longer exists) is skipped.
 */
export function summarize(keys: Iterable<SelKey>, lookup: (key: SelKey) => TileValue | undefined): SelectionSummary {
  let sum = 0, count = 0, doneCount = 0;
  const lineRaw: Partial<Record<Line, number>> = {};
  const linesPresent = new Set<Line>();
  for (const key of keys) {
    const v = lookup(key);
    if (!v) continue;
    const { line } = parseTileKey(key);
    linesPresent.add(line);
    if (v.done) { doneCount++; continue; }
    sum += v.hours;
    if (v.hours > 0) count++;
    lineRaw[line] = (lineRaw[line] || 0) + v.hours;
  }
  const byLine: Partial<Record<Line, number>> = {};
  if (linesPresent.size > 1) {
    for (const l of linesPresent) byLine[l] = round1(lineRaw[l] || 0);
  }
  return { sum: round1(sum), count, avg: count ? round1(sum / count) : 0, byLine, doneCount };
}
