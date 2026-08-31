// Verified scheduling engine — lifted verbatim from the prototype.
// Operating schedule: Mon–Thu 7:00–16:00 (with breaks at 8:20, 10:20, 11:30 lunch,
// 13:50); Fri 7:00–13:30 (with breaks at 9:50 and 11:30 lunch). Sat/Sun off.
//
// Time values are integer minutes-from-midnight. `calcFinish` consumes raw
// hour budgets and walks the clock forward day by day, skipping breaks and
// closed days, returning the exact finish Date plus a human label and the
// number of whole days out (0 == today).

export type BreakPair = [number, number]; // [start_minute, duration]
export interface DayConfig {
  start: number;
  end: number;
  breaks: BreakPair[];
}

export const M = (h: number, m: number = 0): number => h * 60 + m;

export const SCHEDULE: Record<number, DayConfig> = {
  1: { start: M(7), end: M(16),    breaks: [[M(8, 20), 10], [M(10, 20), 10], [M(11, 30), 30], [M(13, 50), 10]] },
  2: { start: M(7), end: M(16),    breaks: [[M(8, 20), 10], [M(10, 20), 10], [M(11, 30), 30], [M(13, 50), 10]] },
  3: { start: M(7), end: M(16),    breaks: [[M(8, 20), 10], [M(10, 20), 10], [M(11, 30), 30], [M(13, 50), 10]] },
  4: { start: M(7), end: M(16),    breaks: [[M(8, 20), 10], [M(10, 20), 10], [M(11, 30), 30], [M(13, 50), 10]] },
  5: { start: M(7), end: M(13, 30), breaks: [[M(9, 50), 10], [M(11, 30), 30]] },
};

export interface AdvanceResult {
  finishedMin: number | null;
  remainingWork: number;
}

export function advanceWithinDay(cfg: DayConfig | undefined, fromMin: number, workMin: number): AdvanceResult {
  if (!cfg) return { finishedMin: null, remainingWork: workMin };
  let clock = Math.max(fromMin, cfg.start),
    work = workMin;
  const breaks = cfg.breaks
    .map(([s, d]) => ({ bStart: s, bEnd: s + d }))
    .sort((a, b) => a.bStart - b.bStart);
  while (work > 0) {
    if (clock >= cfg.end) return { finishedMin: null, remainingWork: work };
    const inB = breaks.find((b) => clock >= b.bStart && clock < b.bEnd);
    if (inB) {
      clock = inB.bEnd;
      continue;
    }
    const nb = breaks.find((b) => b.bStart > clock);
    const segEnd = nb ? Math.min(nb.bStart, cfg.end) : cfg.end;
    const cap = segEnd - clock;
    if (work <= cap) return { finishedMin: clock + work, remainingWork: 0 };
    work -= cap;
    clock = segEnd;
  }
  return { finishedMin: clock, remainingWork: 0 };
}

export function fmtClock(min: number): string {
  const h = Math.floor(min / 60),
    m = Math.round(min % 60);
  const ap = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return h12 + ':' + String(m).padStart(2, '0') + ' ' + ap;
}

export interface FinishResult {
  finish: Date | null;
  label: string;
  daysOut: number;
}

export function calcFinish(now: Date, hoursNeeded: number, maxDays: number = 60): FinishResult {
  let work = Math.round(hoursNeeded * 60);
  if (work <= 0) return { finish: new Date(now), label: 'Complete', daysOut: 0 };
  const cur = new Date(now);
  let startMin = cur.getHours() * 60 + cur.getMinutes();
  for (let d = 0; d < maxDays; d++) {
    const cfg = SCHEDULE[cur.getDay()];
    if (cfg) {
      const from = d === 0 ? startMin : cfg.start;
      const { finishedMin, remainingWork } = advanceWithinDay(cfg, from, work);
      if (finishedMin !== null) {
        const f = new Date(cur);
        f.setHours(0, 0, 0, 0);
        f.setMinutes(finishedMin);
        return { finish: f, label: fmtClock(finishedMin), daysOut: d };
      }
      work = remainingWork;
    }
    cur.setDate(cur.getDate() + 1);
    cur.setHours(0, 0, 0, 0);
    startMin = 0;
  }
  return { finish: null, label: 'beyond horizon', daysOut: maxDays };
}
