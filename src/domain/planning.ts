/**
 * Pure logic for bills, savings goals and weekly reviews. Unit-tested in planning.test.ts.
 * Dates are local `YYYY-MM-DD`; money is integer minor units.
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
const dayDiff = (from: string, to: string) =>
  Math.round((parse(to).getTime() - parse(from).getTime()) / 86_400_000);

// ── Bills ──────────────────────────────────────────────────────────

/** Every due date of a monthly bill between `from` and `to` (inclusive). Day 31 → month end. */
export function billDueDates(dueDay: number, from: string, to: string): string[] {
  const out: string[] = [];
  const start = parse(from);
  for (let y = start.getFullYear(), m = start.getMonth(); ; m++) {
    const last = new Date(y, m + 1, 0).getDate();
    const due = iso(new Date(y, m, Math.min(dueDay, last)));
    if (due > to) break;
    if (due >= from) out.push(due);
  }
  return out;
}

export type BillStatus = 'paid' | 'overdue' | 'due-today' | 'due-soon' | 'upcoming';

export const DUE_SOON_DAYS = 3;

export function billStatus(dueDate: string, paid: boolean, today: string): BillStatus {
  if (paid) return 'paid';
  const diff = dayDiff(today, dueDate);
  if (diff < 0) return 'overdue';
  if (diff === 0) return 'due-today';
  if (diff <= DUE_SOON_DAYS) return 'due-soon';
  return 'upcoming';
}

export function dueLabel(dueDate: string, today: string) {
  const diff = dayDiff(today, dueDate);
  if (diff === 0) return 'Due today';
  if (diff === 1) return 'Due tomorrow';
  if (diff === -1) return 'Overdue by 1 day';
  if (diff < 0) return `Overdue by ${-diff} days`;
  return `Due in ${diff} days`;
}

// ── Goals ──────────────────────────────────────────────────────────

export type GoalProgress = {
  saved: number;
  remaining: number;
  /** 0–100, capped. */
  percent: number;
  done: boolean;
  /** Whole months left until the target date (at least 1), or null without a date. */
  monthsLeft: number | null;
  /** Amount to save per month to hit the target date, or null. */
  perMonth: number | null;
};

export function goalProgress(
  target: number,
  saved: number,
  targetDate: string | null,
  today: string
): GoalProgress {
  const remaining = Math.max(0, target - saved);
  const percent = Math.min(100, Math.floor((saved / target) * 100));
  let monthsLeft: number | null = null;
  if (targetDate) {
    const t = parse(targetDate);
    const n = parse(today);
    monthsLeft = Math.max(1, (t.getFullYear() - n.getFullYear()) * 12 + (t.getMonth() - n.getMonth()));
  }
  return {
    saved,
    remaining,
    percent,
    done: remaining === 0,
    monthsLeft,
    perMonth: monthsLeft && remaining > 0 ? Math.ceil(remaining / monthsLeft / 100) * 100 : null,
  };
}

// ── Weeks ──────────────────────────────────────────────────────────

/** Monday–Sunday week containing `date`, shifted by `offset` weeks. */
export function weekRange(date: Date, offset = 0) {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7));
  const start = addDays(iso(monday), offset * 7);
  return { start, end: addDays(start, 6) };
}

/** % change from `previous` to `current`, or null when there's nothing to compare. */
export function percentChange(current: number, previous: number) {
  if (previous === 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}
