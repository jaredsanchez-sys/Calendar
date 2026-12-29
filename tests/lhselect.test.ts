import { describe, it, expect } from 'vitest';
import { rectKeys, toggleKey, pruneSelection, summarize, tileKey, parseTileKey } from '../lib/lhselect';

describe('lhselect — tileKey/parseTileKey', () => {
  it('round-trips itemId + line, including itemIds containing a colon', () => {
    const key = tileKey('it:1', 3);
    expect(parseTileKey(key)).toEqual({ itemId: 'it:1', line: 3 });
  });
});

describe('lhselect — rectKeys', () => {
  const rows = ['r1', 'r2', 'r3', 'r4'];

  it('the rectangle for 3 rows x 1 line is just those 3 tiles on that line', () => {
    const keys = rectKeys(rows, { itemId: 'r1', line: 1 }, { itemId: 'r3', line: 1 });
    expect(new Set(keys)).toEqual(new Set([tileKey('r1', 1), tileKey('r2', 1), tileKey('r3', 1)]));
  });

  it('normalizes reversed anchor/target order (dragging upward or leftward)', () => {
    const forward = rectKeys(rows, { itemId: 'r1', line: 1 }, { itemId: 'r3', line: 3 });
    const backward = rectKeys(rows, { itemId: 'r3', line: 3 }, { itemId: 'r1', line: 1 });
    expect(new Set(backward)).toEqual(new Set(forward));
    expect(forward).toHaveLength(9); // 3 rows x 3 lines
  });

  it('a single point rectangle is one tile', () => {
    expect(rectKeys(rows, { itemId: 'r2', line: 2 }, { itemId: 'r2', line: 2 })).toEqual([tileKey('r2', 2)]);
  });

  it('falls back to a single tile if an endpoint row no longer exists (e.g. deleted mid-drag)', () => {
    expect(rectKeys(rows, { itemId: 'r1', line: 1 }, { itemId: 'gone', line: 1 })).toEqual([tileKey('r1', 1)]);
  });
});

describe('lhselect — toggleKey', () => {
  it('adds a key not yet selected', () => {
    const sel = toggleKey(new Set(), tileKey('r1', 1));
    expect(sel.has(tileKey('r1', 1))).toBe(true);
  });

  it('removes a key already selected, leaving the rest untouched', () => {
    const start = new Set([tileKey('r1', 1), tileKey('r2', 1)]);
    const sel = toggleKey(start, tileKey('r1', 1));
    expect(sel.has(tileKey('r1', 1))).toBe(false);
    expect(sel.has(tileKey('r2', 1))).toBe(true);
  });

  it('does not mutate the set passed in', () => {
    const start = new Set([tileKey('r1', 1)]);
    toggleKey(start, tileKey('r2', 1));
    expect(start.has(tileKey('r2', 1))).toBe(false);
  });
});

describe('lhselect — shift-extend (rectKeys from a fixed anchor)', () => {
  const rows = ['r1', 'r2', 'r3', 'r4'];

  it('extends a rectangle from the anchor to a new target, replacing the prior selection', () => {
    const anchor = { itemId: 'r2', line: 1 };
    const firstClick = rectKeys(rows, anchor, anchor);
    expect(firstClick).toEqual([tileKey('r2', 1)]);
    // Shift-click r4/line 2: rectangle anchor(r2,1) -> target(r4,2), not a union with firstClick.
    const extended = new Set(rectKeys(rows, anchor, { itemId: 'r4', line: 2 }));
    expect(extended).toEqual(
      new Set([tileKey('r2', 1), tileKey('r2', 2), tileKey('r3', 1), tileKey('r3', 2), tileKey('r4', 1), tileKey('r4', 2)]),
    );
  });
});

describe('lhselect — pruneSelection', () => {
  it('drops keys whose tile no longer exists after a re-render, without warning', () => {
    const sel = new Set([tileKey('r1', 1), tileKey('gone', 1)]);
    const existing = new Set([tileKey('r1', 1), tileKey('r2', 1)]);
    expect(pruneSelection(sel, existing)).toEqual(new Set([tileKey('r1', 1)]));
  });

  it('an empty result when nothing remains', () => {
    const sel = new Set([tileKey('gone', 1)]);
    expect(pruneSelection(sel, new Set()).size).toBe(0);
  });
});

describe('lhselect — summarize', () => {
  function lookupFrom(values: Record<string, { hours: number; done: boolean }>) {
    return (key: string) => values[key];
  }

  it('Illy 948/949/952 L1: 3.3 + 5.1 + 3.0 = 11.4, Count 3, Avg 3.8', () => {
    const keys = [tileKey('illy948', 1), tileKey('illy949', 1), tileKey('illy952', 1)];
    const lookup = lookupFrom({
      [tileKey('illy948', 1)]: { hours: 3.3, done: false },
      [tileKey('illy949', 1)]: { hours: 5.1, done: false },
      [tileKey('illy952', 1)]: { hours: 3.0, done: false },
    });
    const s = summarize(keys, lookup);
    expect(s.sum).toBe(11.4);
    expect(s.count).toBe(3);
    expect(s.avg).toBe(3.8);
    expect(s.byLine).toEqual({}); // only one line selected -> no breakdown
    expect(s.doneCount).toBe(0);
  });

  it('a "–" (no-hours) tile counts as 0 toward Sum and is left out of Count', () => {
    const keys = [tileKey('a', 1), tileKey('b', 1)];
    const lookup = lookupFrom({
      [tileKey('a', 1)]: { hours: 4, done: false },
      [tileKey('b', 1)]: { hours: 0, done: false }, // "–"
    });
    const s = summarize(keys, lookup);
    expect(s.sum).toBe(4);
    expect(s.count).toBe(1); // the 0-hour tile isn't counted
    expect(s.avg).toBe(4);
  });

  it('done tiles are left out of sum/count/avg and counted as "done not counted"', () => {
    const keys = [tileKey('a', 1), tileKey('b', 1)];
    const lookup = lookupFrom({
      [tileKey('a', 1)]: { hours: 4, done: false },
      [tileKey('b', 1)]: { hours: 6, done: true },
    });
    const s = summarize(keys, lookup);
    expect(s.sum).toBe(4);
    expect(s.count).toBe(1);
    expect(s.avg).toBe(4);
    expect(s.doneCount).toBe(1);
  });

  it('more than one line selected produces a per-line breakdown, rounded to 1 decimal', () => {
    const keys = [tileKey('a', 1), tileKey('b', 1), tileKey('c', 2)];
    const lookup = lookupFrom({
      [tileKey('a', 1)]: { hours: 6.15, done: false },
      [tileKey('b', 1)]: { hours: 5.25, done: false },
      [tileKey('c', 2)]: { hours: 42.1, done: false },
    });
    const s = summarize(keys, lookup);
    expect(s.byLine).toEqual({ 1: 11.4, 2: 42.1 });
    expect(s.sum).toBe(53.5);
  });

  it('a key with no matching tile (pruned/missing) is simply skipped', () => {
    const s = summarize([tileKey('ghost', 1)], () => undefined);
    expect(s.sum).toBe(0);
    expect(s.count).toBe(0);
    expect(s.avg).toBe(0);
    expect(s.doneCount).toBe(0);
  });

  it('avg is 0, not NaN, when nothing selected has hours', () => {
    const s = summarize([tileKey('a', 1)], lookupFrom({ [tileKey('a', 1)]: { hours: 0, done: false } }));
    expect(s.avg).toBe(0);
  });
});
