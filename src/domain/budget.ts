/**
 * Pure budgeting logic — no React, no database. Unit-tested in budget.test.ts.
 * Dates are local calendar days as `YYYY-MM-DD`; money is integer minor units (paise).
 */

export type Cycle = { start: string; end: string };
export type Split = { needs: number; wants: number; savings: number };

export const DEFAULT_SPLIT: Split = { needs: 50, wants: 30, savings: 20 };

/** Days before the next payday when Payday Mode assumes an early salary is for the next cycle. */
export const EARLY_SALARY_DAYS = 5;

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const daysInMonth = (year: number, month: number) => new Date(year, month + 1, 0).getDate();

/** Payday falls on `paydayDay`, or the month's last day if the month is shorter (e.g. 31 → Feb 28). */
function paydayIn(year: number, month: number, paydayDay: number) {
  return new Date(year, month, Math.min(paydayDay, daysInMonth(year, month)));
}

/** The pay cycle containing `date`: from the most recent payday up to the day before the next one. */
export function cycleFor(date: Date, paydayDay: number): Cycle {
  const y = date.getFullYear();
  const m = date.getMonth();
  const thisMonth = paydayIn(y, m, paydayDay);
  const start = date.getDate() >= thisMonth.getDate() ? thisMonth : paydayIn(y, m - 1, paydayDay);
  const next = paydayIn(start.getFullYear(), start.getMonth() + 1, paydayDay);
  const end = new Date(next.getFullYear(), next.getMonth(), next.getDate() - 1);
  return { start: iso(start), end: iso(end) };
}

/** The cycle `offset` cycles away from the one containing `date` (−1 = previous). */
export function shiftCycle(cycle: Cycle, offset: number, paydayDay: number): Cycle {
  if (offset === 0) return cycle;
  if (offset > 0) {
    const nextStart = parse(cycle.end);
    nextStart.setDate(nextStart.getDate() + 1);
    return shiftCycle(cycleFor(nextStart, paydayDay), offset - 1, paydayDay);
  }
  const prevEnd = parse(cycle.start);
  prevEnd.setDate(prevEnd.getDate() - 1);
  return shiftCycle(cycleFor(prevEnd, paydayDay), offset + 1, paydayDay);
}

/** Inclusive day count between two `YYYY-MM-DD` dates. */
export function daysBetween(from: string, to: string) {
  return Math.round((parse(to).getTime() - parse(from).getTime()) / 86_400_000) + 1;
}

/** Days left in the cycle including `today` (0 if the cycle is over, full length if not started). */
export function daysLeft(cycle: Cycle, today: string) {
  if (today > cycle.end) return 0;
  return daysBetween(today < cycle.start ? cycle.start : today, cycle.end);
}

/**
 * Which cycle a salary received on `date` most likely pays for: salaries that land within
 * EARLY_SALARY_DAYS before payday (common in India) belong to the upcoming cycle.
 */
export function suggestedPlanCycle(date: Date, paydayDay: number): Cycle {
  const current = cycleFor(date, paydayDay);
  return daysLeft(current, iso(date)) <= EARLY_SALARY_DAYS
    ? shiftCycle(current, 1, paydayDay)
    : current;
}

/** Splits `income` by percentages. Rounding leftovers go to Needs so the parts always sum to income. */
export function splitAmounts(income: number, split: Split): Split {
  const wants = Math.floor((income * split.wants) / 100);
  const savings = Math.floor((income * split.savings) / 100);
  return { needs: income - wants - savings, wants, savings };
}

/**
 * Adjusts one percentage and rebalances the others so the total stays 100.
 * The change is taken from (or given to) Wants first, then Needs, then Savings.
 */
export function rebalanceSplit(split: Split, key: keyof Split, value: number): Split {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  const next = { ...split, [key]: v };
  let excess = next.needs + next.wants + next.savings - 100;
  for (const k of (['wants', 'needs', 'savings'] as const).filter((k) => k !== key)) {
    if (excess === 0) break;
    const take = excess > 0 ? Math.min(excess, next[k]) : Math.max(excess, next[k] - 100);
    next[k] -= take;
    excess -= take;
  }
  return next;
}

/**
 * How much can be spent per day for the rest of the cycle:
 * (Needs + Wants budget − bills set aside − already spent on Needs + Wants) ÷ days left.
 * Never negative.
 */
export function dailyAllowance(opts: {
  plan: Split;
  spentNeeds: number;
  spentWants: number;
  daysLeft: number;
  /** Bills to set aside first (they're paid from Needs, not the daily budget). */
  reserved?: number;
}) {
  if (opts.daysLeft <= 0) return 0;
  const remaining =
    opts.plan.needs + opts.plan.wants - (opts.reserved ?? 0) - opts.spentNeeds - opts.spentWants;
  // Whole rupees, rounded down — a daily budget of ₹666.66 is just noise.
  return Math.max(0, Math.floor(remaining / opts.daysLeft / 100) * 100);
}

/**
 * Today's budget, fixed for the whole day: what's left of Needs + Wants *before today*,
 * spread over the days left (including today). Underspending raises tomorrow's budget;
 * overspending lowers it. A fixed `customDaily` overrides the automatic figure.
 */
export function todayBudget(opts: {
  plan: Split | null;
  spentBeforeToday: { needs: number; wants: number };
  spentToday: number;
  daysLeft: number;
  customDaily?: number | null;
  /** All bills due this cycle — bill payments must also be left out of the spends. */
  reserved?: number;
}) {
  const budget =
    opts.customDaily && opts.customDaily > 0
      ? opts.customDaily
      : opts.plan
        ? dailyAllowance({
            plan: opts.plan,
            spentNeeds: opts.spentBeforeToday.needs,
            spentWants: opts.spentBeforeToday.wants,
            daysLeft: opts.daysLeft,
            reserved: opts.reserved,
          })
        : null;
  return { budget, left: budget === null ? null : budget - opts.spentToday };
}

/** Share of income kept as savings, 0–100 (rounded). */
export function savingsRate(income: number, saved: number) {
  return income > 0 ? Math.round((saved / income) * 100) : 0;
}

/** Human date range like "1 Dec – 31 Dec". */
export function formatCycle(cycle: Cycle) {
  const fmt = (s: string) =>
    parse(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return `${fmt(cycle.start)} – ${fmt(cycle.end)}`;
}
