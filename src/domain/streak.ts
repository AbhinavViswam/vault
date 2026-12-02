/**
 * Logging streak: a day counts if the user logged any transaction or checked in.
 * Dates are `YYYY-MM-DD` local days. Pure, unit-tested.
 */

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const addDays = (s: string, n: number) => {
  const d = parse(s);
  d.setDate(d.getDate() + n);
  return iso(d);
};

export type StreakInfo = {
  /** Consecutive logged days ending today — or yesterday, if today isn't logged yet. */
  current: number;
  best: number;
  loggedToday: boolean;
};

export function computeStreak(loggedDates: Iterable<string>, today: string): StreakInfo {
  const days = new Set(loggedDates);
  const loggedToday = days.has(today);

  let current = 0;
  let cursor = loggedToday ? today : addDays(today, -1);
  while (days.has(cursor)) {
    current++;
    cursor = addDays(cursor, -1);
  }

  let best = 0;
  let run = 0;
  let prev: string | null = null;
  for (const day of [...days].filter((d) => d <= today).sort()) {
    run = prev !== null && addDays(prev, 1) === day ? run + 1 : 1;
    best = Math.max(best, run);
    prev = day;
  }

  return { current, best, loggedToday };
}

/** Weeks (Mon–Sun) covering the month of `monthDate`; `null` pads days outside the month. */
export function monthGrid(monthDate: Date): (string | null)[][] {
  const year = monthDate.getFullYear();
  const month = monthDate.getMonth();
  const first = new Date(year, month, 1);
  const days = new Date(year, month + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7; // Monday = 0
  const cells: (string | null)[] = Array(lead).fill(null);
  for (let d = 1; d <= days; d++) cells.push(iso(new Date(year, month, d)));
  while (cells.length % 7) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}
