/** Data shaping for charts. Pure and unit-tested. */

const pad = (n: number) => String(n).padStart(2, '0');

function addDays(iso: string, n: number) {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(y, m - 1, d + n);
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
}

/** The `days` days ending on `end` (inclusive), each with its total (0 if none). */
export function fillDays(end: string, days: number, rows: { date: string; total: number }[]) {
  const byDate = new Map(rows.map((r) => [r.date, r.total]));
  return Array.from({ length: days }, (_, i) => {
    const date = addDays(end, i - days + 1);
    return { date, total: byDate.get(date) ?? 0 };
  });
}

function addMonth(month: string, n: number) {
  const [y, m] = month.split('-').map(Number);
  const t = new Date(y, m - 1 + n, 1);
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}`;
}

/**
 * Running total of savings at the end of each of the last `months` months (ending
 * with `currentMonth`), including everything saved before the window.
 */
export function cumulativeByMonth(rows: { month: string; total: number }[], currentMonth: string, months: number) {
  const first = addMonth(currentMonth, -(months - 1));
  let running = rows.filter((r) => r.month < first).reduce((s, r) => s + r.total, 0);
  const byMonth = new Map(rows.map((r) => [r.month, r.total]));
  return Array.from({ length: months }, (_, i) => {
    const month = addMonth(first, i);
    running += byMonth.get(month) ?? 0;
    return { month, total: running };
  });
}

/** A round axis maximum at or above `value` (1, 2, 2.5, 5 × 10ⁿ). */
export function niceMax(value: number) {
  if (value <= 0) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(value)));
  for (const step of [1, 2, 2.5, 5, 10]) {
    if (value <= step * exp) return step * exp;
  }
  return 10 * exp;
}

/** Index of the item nearest to `x` when `count` items are spread evenly over `width`. */
export function nearestIndex(x: number, width: number, count: number) {
  if (count <= 1 || width <= 0) return 0;
  const i = Math.round((x / width) * (count - 1));
  return Math.min(count - 1, Math.max(0, i));
}
