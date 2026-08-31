import { describe, it, expect } from 'vitest';
import {
  toTentPole,
  coversDate,
  coveredDates,
  cutoffLabel,
  tentPoleStatus,
  assignTentPoleColors,
  polesForDate,
  validateTentPole,
  daysBetween,
  TENT_POLE_COLOR_COUNT,
} from '../lib/tentpole';

const blackFriday = {
  id: 1,
  type: 'tentpole',
  ship: 'Black Friday',
  date: '2026-11-28',
  endDate: '2026-12-01',
  cutoffDate: '2026-11-20',
};

describe('toTentPole', () => {
  it('normalizes a tent pole event', () => {
    expect(toTentPole(blackFriday)).toEqual({
      id: 1,
      name: 'Black Friday',
      start: '2026-11-28',
      end: '2026-12-01',
      cutoff: '2026-11-20',
    });
  });

  it('returns null for ordinary events — including the "tentative" categories', () => {
    expect(toTentPole({ id: 2, type: 'inbound', date: '2026-11-28' })).toBeNull();
    expect(toTentPole({ id: 3, type: 'ib_tent', date: '2026-11-28' })).toBeNull();
    expect(toTentPole({ id: 4, type: 'ob_tent', date: '2026-11-28' })).toBeNull();
  });

  it('a missing or backwards end date collapses to a single-day range', () => {
    expect(toTentPole({ id: 5, type: 'tentpole', ship: 'Prime Day', date: '2026-07-14' })!.end).toBe(
      '2026-07-14',
    );
    expect(
      toTentPole({ id: 6, type: 'tentpole', date: '2026-07-14', endDate: '2026-07-01' })!.end,
    ).toBe('2026-07-14');
  });

  it('picks up legacy rows flagged only by is_tent_pole, and falls back on a blank name', () => {
    const tp = toTentPole({ id: 7, type: 'other', isTentPole: true, date: '2026-07-14', ship: '  ' });
    expect(tp).not.toBeNull();
    expect(tp!.name).toBe('Tent Pole');
  });

  it('returns null when the start date is unusable', () => {
    expect(toTentPole({ id: 8, type: 'tentpole', date: '' })).toBeNull();
    expect(toTentPole({ id: 9, type: 'tentpole', date: 'not-a-date' })).toBeNull();
  });
});

describe('day-cell coverage', () => {
  const tp = toTentPole(blackFriday)!;

  it('covers every day from start through end, inclusive', () => {
    expect(coveredDates(tp)).toEqual(['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01']);
  });

  it('coversDate matches coveredDates on both boundaries and just outside them', () => {
    expect(coversDate(tp, '2026-11-27')).toBe(false); // day before start
    expect(coversDate(tp, '2026-11-28')).toBe(true); // start
    expect(coversDate(tp, '2026-11-30')).toBe(true); // middle, across a month boundary
    expect(coversDate(tp, '2026-12-01')).toBe(true); // end
    expect(coversDate(tp, '2026-12-02')).toBe(false); // day after end
  });

  it('a single-day tent pole covers exactly one day', () => {
    const one = toTentPole({ id: 10, type: 'tentpole', date: '2026-07-14', endDate: '2026-07-14' })!;
    expect(coveredDates(one)).toEqual(['2026-07-14']);
    expect(coversDate(one, '2026-07-13')).toBe(false);
    expect(coversDate(one, '2026-07-15')).toBe(false);
  });

  it('spans a leap day without drifting', () => {
    const leap = toTentPole({ id: 11, type: 'tentpole', date: '2028-02-27', endDate: '2028-03-01' })!;
    expect(coveredDates(leap)).toEqual(['2028-02-27', '2028-02-28', '2028-02-29', '2028-03-01']);
  });

  it('spans a DST switch (US spring forward, Mar 8 2026) without dropping or doubling a day', () => {
    const dst = toTentPole({ id: 12, type: 'tentpole', date: '2026-03-06', endDate: '2026-03-10' })!;
    expect(coveredDates(dst)).toEqual([
      '2026-03-06',
      '2026-03-07',
      '2026-03-08',
      '2026-03-09',
      '2026-03-10',
    ]);
  });

  it('polesForDate returns only the covering poles, ordered by start date', () => {
    const a = toTentPole({ id: 20, type: 'tentpole', ship: 'B', date: '2026-11-28', endDate: '2026-12-01' })!;
    const b = toTentPole({ id: 21, type: 'tentpole', ship: 'A', date: '2026-11-20', endDate: '2026-11-29' })!;
    const c = toTentPole({ id: 22, type: 'tentpole', ship: 'C', date: '2026-12-10', endDate: '2026-12-12' })!;
    expect(polesForDate([a, b, c], '2026-11-28').map((t) => t.name)).toEqual(['A', 'B']);
    expect(polesForDate([a, b, c], '2026-11-30').map((t) => t.name)).toEqual(['B']);
    expect(polesForDate([a, b, c], '2026-12-05')).toEqual([]);
  });
});

describe('cutoff day-count math', () => {
  it('before the start → "N days out"', () => {
    // The worked example from the spec.
    expect(cutoffLabel('2026-11-20', '2026-11-28')).toBe('Cutoff — 8 days out');
  });

  it('one day before the start → singular', () => {
    expect(cutoffLabel('2026-11-27', '2026-11-28')).toBe('Cutoff — 1 day out');
  });

  it('on the start date → "Day of"', () => {
    expect(cutoffLabel('2026-11-28', '2026-11-28')).toBe('Cutoff — Day of');
  });

  it('after the start date → "Past"', () => {
    expect(cutoffLabel('2026-11-30', '2026-11-28')).toBe('Cutoff — Past');
  });

  it('counts calendar days across a month boundary', () => {
    expect(daysBetween('2026-11-20', '2026-12-01')).toBe(11);
    expect(cutoffLabel('2026-11-20', '2026-12-01')).toBe('Cutoff — 11 days out');
  });
});

describe('tentPoleStatus', () => {
  const tp = toTentPole(blackFriday)!; // 2026-11-28 → 2026-12-01

  it('before the start', () => {
    expect(tentPoleStatus(tp, '2026-11-20')).toBe('Starts in 8 days');
    expect(tentPoleStatus(tp, '2026-11-27')).toBe('Starts in 1 day');
  });

  it('in progress, first / middle / last day', () => {
    expect(tentPoleStatus(tp, '2026-11-28')).toBe('In progress: day 1 of 4');
    expect(tentPoleStatus(tp, '2026-11-30')).toBe('In progress: day 3 of 4');
    expect(tentPoleStatus(tp, '2026-12-01')).toBe('In progress: day 4 of 4');
  });

  it('after the end', () => {
    expect(tentPoleStatus(tp, '2026-12-02')).toBe('Ended 1 day ago');
    expect(tentPoleStatus(tp, '2026-12-11')).toBe('Ended 10 days ago');
  });
});

describe('assignTentPoleColors', () => {
  const make = (id: number, start: string, end: string) =>
    toTentPole({ id, type: 'tentpole', ship: `TP${id}`, date: start, endDate: end })!;

  it('two overlapping tent poles get different colors', () => {
    const a = make(1, '2026-11-28', '2026-12-01');
    const b = make(2, '2026-11-30', '2026-12-05');
    const colors = assignTentPoleColors([a, b]);
    expect(colors[1]).not.toBe(colors[2]);
  });

  it('poles that only touch at a single shared day still differ', () => {
    const a = make(1, '2026-11-01', '2026-11-10');
    const b = make(2, '2026-11-10', '2026-11-20');
    const colors = assignTentPoleColors([a, b]);
    expect(colors[1]).not.toBe(colors[2]);
  });

  it('non-overlapping poles may reuse the base color', () => {
    const a = make(1, '2026-11-01', '2026-11-05');
    const b = make(2, '2026-12-01', '2026-12-05');
    const colors = assignTentPoleColors([a, b]);
    expect(colors[1]).toBe(0);
    expect(colors[2]).toBe(0);
  });

  it('every pole in a mutually overlapping group of 5 gets a distinct color', () => {
    const poles = [1, 2, 3, 4, 5].map((i) => make(i, '2026-11-01', '2026-11-30'));
    const colors = assignTentPoleColors(poles);
    expect(new Set(Object.values(colors)).size).toBe(TENT_POLE_COLOR_COUNT);
  });

  it('is stable — the same input always yields the same assignment', () => {
    const poles = [make(3, '2026-11-05', '2026-11-20'), make(1, '2026-11-01', '2026-11-10')];
    expect(assignTentPoleColors(poles)).toEqual(assignTentPoleColors(poles.slice().reverse()));
  });

  it('never returns an index outside the palette', () => {
    const poles = Array.from({ length: 9 }, (_, i) => make(i + 1, '2026-11-01', '2026-11-30'));
    Object.values(assignTentPoleColors(poles)).forEach((c) => {
      expect(c).toBeGreaterThanOrEqual(0);
      expect(c).toBeLessThan(TENT_POLE_COLOR_COUNT);
    });
  });
});

describe('validateTentPole', () => {
  it('accepts a well-formed tent pole', () => {
    expect(
      validateTentPole({ start: '2026-11-28', end: '2026-12-01', cutoff: '2026-11-20' }),
    ).toEqual({});
  });

  it('blocks an end date before the start date', () => {
    const v = validateTentPole({ start: '2026-11-28', end: '2026-11-27' });
    expect(v.error).toBe('End date must be on or after the start date.');
  });

  it('allows end === start', () => {
    expect(validateTentPole({ start: '2026-11-28', end: '2026-11-28' }).error).toBeUndefined();
  });

  it('requires both dates', () => {
    expect(validateTentPole({ end: '2026-12-01' }).error).toMatch(/start date/i);
    expect(validateTentPole({ start: '2026-11-28' }).error).toMatch(/end date/i);
  });

  it('warns but does not block when the cut-off lands after the start', () => {
    const v = validateTentPole({ start: '2026-11-28', end: '2026-12-01', cutoff: '2026-11-30' });
    expect(v.error).toBeUndefined();
    expect(v.warning).toMatch(/after the start date/i);
  });

  it('a cut-off on the start date is neither an error nor a warning', () => {
    expect(
      validateTentPole({ start: '2026-11-28', end: '2026-12-01', cutoff: '2026-11-28' }),
    ).toEqual({});
  });

  it('no cut-off at all is fine — it is optional', () => {
    expect(validateTentPole({ start: '2026-11-28', end: '2026-12-01', cutoff: null })).toEqual({});
  });
});
