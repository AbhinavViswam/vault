/**
 * How the user gets paid, and what that means for budget periods. Pure and unit-tested.
 *
 * - monthly:   one salary on a fixed day → the payday plan (budget_plans), periods payday → payday.
 * - weekly:    pay on a fixed weekday → periods are weeks starting on that day.
 * - daily:     wages most days → periods are calendar months; today's budget = what's left now.
 * - irregular: freelance/gig → periods are calendar months; spread over the rest of the month.
 *
 * For everything except monthly, the budget comes only from income actually logged in the
 * period ("earned"), split by the user's Needs/Wants/Savings percentages.
 */
import { cycleFor, daysLeft, type Cycle, type Split } from './budget';

export type PayFrequency = 'monthly' | 'weekly' | 'daily' | 'irregular';
export const PAY_FREQUENCIES: PayFrequency[] = ['daily', 'weekly', 'monthly', 'irregular'];

export const PAY_FREQUENCY_LABEL: Record<PayFrequency, string> = {
  daily: 'Daily wages',
  weekly: 'Weekly',
  monthly: 'Monthly salary',
  irregular: 'Irregular / freelance',
};

export const PAY_FREQUENCY_HINT: Record<PayFrequency, string> = {
  daily: 'Paid for each day you work',
  weekly: 'Paid once a week',
  monthly: 'One salary every month',
  irregular: 'Gigs, clients, business — it varies',
};

/** 0 = Sunday … 6 = Saturday (like `Date.getDay()`). */
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export type PaySchedule = {
  frequency: PayFrequency;
  /** Day of month for monthly pay (1–31). */
  paydayDay: number;
  /** Weekday for weekly pay (0 = Sunday). */
  weekday: number;
};

/** Budget comes from income as it's logged, not from a payday plan. */
export const isEarned = (f: PayFrequency) => f !== 'monthly';

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const addDays = (s: string, n: number) => {
  const d = parse(s);
  return iso(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
};

/** The budget period containing `date`. */
export function periodFor(date: Date, s: PaySchedule): Cycle {
  if (s.frequency === 'monthly') return cycleFor(date, s.paydayDay);
  if (s.frequency === 'weekly') {
    const back = (date.getDay() - s.weekday + 7) % 7;
    const start = new Date(date.getFullYear(), date.getMonth(), date.getDate() - back);
    return { start: iso(start), end: addDays(iso(start), 6) };
  }
  return cycleFor(date, 1); // calendar month
}

/** The period `offset` periods away (−1 = previous). */
export function shiftPeriod(period: Cycle, offset: number, s: PaySchedule): Cycle {
  let p = period;
  for (let i = 0; i < Math.abs(offset); i++) {
    p = periodFor(parse(offset > 0 ? addDays(p.end, 1) : addDays(p.start, -1)), s);
  }
  return p;
}

/**
 * Every budget period from the one containing `first` (the first thing ever logged) up to the
 * current one — newest first, so index = how many periods back (offset −i). Capped at `max`.
 */
export function periodsSince(first: string | null, now: Date, s: PaySchedule, max = 120): Cycle[] {
  const current = periodFor(now, s);
  const out = [current];
  if (!first) return out;
  let p = current;
  while (out.length < max && p.start > first) {
    p = shiftPeriod(p, -1, s);
    out.push(p);
  }
  return out;
}

/**
 * How many days today's leftover spending money must last.
 * Daily wages: just today — tomorrow's work brings tomorrow's money.
 */
export function budgetDays(s: PaySchedule, period: Cycle, today: string) {
  if (s.frequency === 'daily') return today >= period.start && today <= period.end ? 1 : 0;
  return daysLeft(period, today);
}

/** The next expected payday, or null when pay isn't on a fixed schedule (daily/irregular). */
export function nextPayday(s: PaySchedule, period: Cycle): string | null {
  return s.frequency === 'monthly' || s.frequency === 'weekly' ? addDays(period.end, 1) : null;
}

/** "Save ₹80 of today's ₹400?" — the savings share of a pay, in whole rupees. */
export function suggestedSaving(amount: number, split: Split) {
  return Math.floor((amount * split.savings) / 100 / 100) * 100;
}

/** "50/30/20" ⇄ Split. Falls back to null for anything that doesn't add up to 100. */
export function parseSplit(v: string | null): Split | null {
  if (!v) return null;
  const [needs, wants, savings] = v.split('/').map(Number);
  if (![needs, wants, savings].every((n) => Number.isInteger(n) && n >= 0)) return null;
  return needs + wants + savings === 100 ? { needs, wants, savings } : null;
}
export const formatSplit = (s: Split) => `${s.needs}/${s.wants}/${s.savings}`;

/** Words for the screens, so "salary"/"payday" only shows to people who have one. */
export function payWords(f: PayFrequency) {
  switch (f) {
    case 'monthly':
      return { pay: 'salary', period: 'month', planCta: 'Plan my salary' };
    case 'weekly':
      return { pay: 'weekly pay', period: 'week', planCta: 'Log my pay' };
    case 'daily':
      return { pay: 'wages', period: 'month', planCta: 'Log today’s earnings' };
    case 'irregular':
      return { pay: 'income', period: 'month', planCta: 'Log money I earned' };
  }
}
