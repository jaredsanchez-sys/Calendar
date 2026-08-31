import { describe, it, expect } from 'vitest';
import { calcFinish, advanceWithinDay, SCHEDULE, fmtClock, M } from '../lib/schedule';

// Anchor: Jan 5 2026 is a Monday.
const monday = (h: number, m: number = 0) => new Date(2026, 0, 5, h, m, 0, 0);
const friday = (h: number, m: number = 0) => new Date(2026, 0, 9, h, m, 0, 0);

describe('calcFinish', () => {
  it('zero hours → returns "Complete" at start time, daysOut 0', () => {
    const start = monday(9, 0);
    const r = calcFinish(start, 0);
    expect(r.label).toBe('Complete');
    expect(r.daysOut).toBe(0);
    expect(r.finish!.getTime()).toBe(start.getTime());
  });

  it('negative hours → returns "Complete" immediately', () => {
    const start = monday(9, 0);
    const r = calcFinish(start, -3);
    expect(r.label).toBe('Complete');
    expect(r.daysOut).toBe(0);
  });

  it('5h at Mon 09:00 → Mon 14:50 (accounting for all M-Th breaks at 10:20, 11:30, 13:50)', () => {
    // NOTE: TASK.md's hint says 14:00, but the verified engine produces 14:50.
    // The break at 13:50 (10 min) lies inside the 5-hour wall window and the
    // engine consumes it, pushing the finish 50 minutes past 14:00. Flagged
    // in the summary; the prototype's behavior is authoritative.
    const start = monday(9, 0);
    const r = calcFinish(start, 5);
    expect(r.label).toBe('2:50 PM');
    expect(r.daysOut).toBe(0);
    expect(r.finish!.getHours()).toBe(14);
    expect(r.finish!.getMinutes()).toBe(50);
  });

  it('build that exhausts Mon at 16:00 cutoff → resumes Tue at 07:00', () => {
    // Start at Mon 15:50; 1 hour of work needs 10 min more on Mon (to 16:00)
    // then 50 min on Tue starting at 07:00 → finish Tue 07:50.
    const start = monday(15, 50);
    const r = calcFinish(start, 1);
    expect(r.daysOut).toBe(1);
    expect(r.finish!.getDay()).toBe(2); // Tuesday
    expect(r.finish!.getHours()).toBe(7);
    expect(r.finish!.getMinutes()).toBe(50);
  });

  it('build that spans Friday → Monday (Sat/Sun skipped)', () => {
    // Friday end is 13:30. Start Friday 13:00 with 1h of work:
    //  - Fri 13:00 → 13:30 = 30 min work (no break in that span), 30 min left
    //  - Sat/Sun: cfg undefined → skipped (work stays 30 min)
    //  - Mon 07:00 → 07:30 = finish at 07:30
    const start = friday(13, 0);
    const r = calcFinish(start, 1);
    expect(r.daysOut).toBe(3);
    expect(r.finish!.getDay()).toBe(1); // Monday
    expect(r.finish!.getHours()).toBe(7);
    expect(r.finish!.getMinutes()).toBe(30);
  });

  it('finish exactly at a break boundary is not pushed past the break', () => {
    // Start Mon 09:00 with 80 min of work → exhaust segment at exactly 10:20.
    // advanceWithinDay returns finishedMin=10:20 immediately when work<=cap.
    const r = advanceWithinDay(SCHEDULE[1], M(9, 0), 80);
    expect(r.finishedMin).toBe(M(10, 20)); // 620 min = 10:20, not 10:30
  });

  it('50h starting Mon 09:00 → next-next Tue at 13:50 (daysOut 8)', () => {
    // Hand-computed cumulative work:
    //   Mon partial (9:00-16:00):  370 min
    //   Tue full:                  480 min  → 850
    //   Wed full:                  480 min  → 1330
    //   Thu full:                  480 min  → 1810
    //   Fri full:                  350 min  → 2160
    //   Sat/Sun:                     0
    //   next Mon full:             480 min  → 2640
    //   next Tue: need 360 more min of work
    //     7:00→8:20 80, skip→8:30, 8:30→10:20 110, skip→10:30,
    //     10:30→11:30 60, skip→12:00, 12:00→13:50 110 = exactly 360 → finish 13:50
    const start = monday(9, 0);
    const r = calcFinish(start, 50);
    expect(r.daysOut).toBe(8);
    expect(r.finish!.getDate()).toBe(13);    // Jan 13 2026
    expect(r.finish!.getMonth()).toBe(0);
    expect(r.finish!.getFullYear()).toBe(2026);
    expect(r.finish!.getHours()).toBe(13);
    expect(r.finish!.getMinutes()).toBe(50);
    expect(r.label).toBe('1:50 PM');
  });

  it('fmtClock formats 12-hour with AM/PM correctly', () => {
    expect(fmtClock(0)).toBe('12:00 AM');
    expect(fmtClock(M(7, 30))).toBe('7:30 AM');
    expect(fmtClock(M(12, 0))).toBe('12:00 PM');
    expect(fmtClock(M(13, 50))).toBe('1:50 PM');
  });
});
