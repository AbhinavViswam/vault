import { describe, expect, it } from '@jest/globals';

import { dailyAllowance, splitAmounts } from './budget';
import {
  budgetDays,
  nextPayday,
  parseSplit,
  periodFor,
  periodsSince,
  shiftPeriod,
  suggestedSaving,
  type PaySchedule,
} from './pay';

const d = (s: string) => new Date(`${s}T12:00:00`);
const sched = (frequency: PaySchedule['frequency'], extra: Partial<PaySchedule> = {}): PaySchedule => ({
  frequency,
  paydayDay: 1,
  weekday: 5,
  ...extra,
});

describe('periodFor', () => {
  it('monthly uses the payday', () => {
    expect(periodFor(d('2026-12-03'), sched('monthly', { paydayDay: 25 }))).toEqual({ start: '2026-11-25', end: '2026-12-24' });
  });
  it('weekly starts on the payday weekday', () => {
    // 2026-12-03 is a Thursday; payday Friday → period started last Friday 27 Nov.
    expect(periodFor(d('2026-12-03'), sched('weekly', { weekday: 5 }))).toEqual({ start: '2026-11-27', end: '2026-12-03' });
    expect(periodFor(d('2026-12-04'), sched('weekly', { weekday: 5 }))).toEqual({ start: '2026-12-04', end: '2026-12-10' });
  });
  it('daily and irregular use calendar months', () => {
    expect(periodFor(d('2026-12-03'), sched('daily'))).toEqual({ start: '2026-12-01', end: '2026-12-31' });
    expect(periodFor(d('2026-02-14'), sched('irregular'))).toEqual({ start: '2026-02-01', end: '2026-02-28' });
  });
});

describe('shiftPeriod', () => {
  it('moves weeks and months', () => {
    const w = sched('weekly', { weekday: 1 });
    expect(shiftPeriod(periodFor(d('2026-12-03'), w), -1, w)).toEqual({ start: '2026-11-23', end: '2026-11-29' });
    const m = sched('daily');
    expect(shiftPeriod(periodFor(d('2026-01-10'), m), -1, m)).toEqual({ start: '2025-12-01', end: '2025-12-31' });
    expect(shiftPeriod(periodFor(d('2026-01-10'), m), 2, m)).toEqual({ start: '2026-03-01', end: '2026-03-31' });
  });
});

describe('budgetDays / nextPayday', () => {
  const month = { start: '2026-12-01', end: '2026-12-31' };
  it('daily wages budget one day at a time', () => {
    expect(budgetDays(sched('daily'), month, '2026-12-10')).toBe(1);
  });
  it('irregular spreads over the rest of the month', () => {
    expect(budgetDays(sched('irregular'), month, '2026-12-10')).toBe(22);
  });
  it('only fixed schedules have a next payday', () => {
    expect(nextPayday(sched('weekly'), { start: '2026-11-27', end: '2026-12-03' })).toBe('2026-12-04');
    expect(nextPayday(sched('daily'), month)).toBeNull();
    expect(nextPayday(sched('irregular'), month)).toBeNull();
  });
});

describe('earned budgets — never budget money not earned yet', () => {
  const split = { needs: 50, wants: 30, savings: 20 };

  it('daily wage: yesterday’s leftover + today’s pay is today’s budget', () => {
    // Earned ₹400 + ₹500 this month, spent ₹300 before today, no bills.
    const plan = splitAmounts(90_000, split); // paise
    expect(dailyAllowance({ plan, spentNeeds: 20_000, spentWants: 10_000, daysLeft: 1 })).toBe(72_000 - 30_000);
  });

  it('nothing earned → nothing to spend (no negative budgets)', () => {
    const plan = splitAmounts(0, split);
    expect(dailyAllowance({ plan, spentNeeds: 5_000, spentWants: 0, daysLeft: 1 })).toBe(0);
  });

  it('bills are set aside first', () => {
    const plan = splitAmounts(100_000, split); // ₹1000 earned → ₹800 to spend
    expect(dailyAllowance({ plan, spentNeeds: 0, spentWants: 0, daysLeft: 1, reserved: 50_000 })).toBe(30_000);
  });

  it('suggests the savings share in whole rupees', () => {
    expect(suggestedSaving(40_000, split)).toBe(8_000);
    expect(suggestedSaving(45_550, split)).toBe(9_100);
    expect(suggestedSaving(40_000, { needs: 60, wants: 40, savings: 0 })).toBe(0);
  });
});

describe('parseSplit', () => {
  it('round-trips and rejects junk', () => {
    expect(parseSplit('60/20/20')).toEqual({ needs: 60, wants: 20, savings: 20 });
    expect(parseSplit('60/20/30')).toBeNull();
    expect(parseSplit('abc')).toBeNull();
    expect(parseSplit(null)).toBeNull();
  });
});

describe('periodsSince (Plan month list)', () => {
  it('lists every pay month from the first entry to now, newest first', () => {
    const m = sched('monthly', { paydayDay: 6 });
    const list = periodsSince('2026-09-20', d('2026-12-03'), m);
    expect(list).toEqual([
      { start: '2026-11-06', end: '2026-12-05' },
      { start: '2026-10-06', end: '2026-11-05' },
      { start: '2026-09-06', end: '2026-10-05' },
    ]);
  });
  it('just the current one when nothing is logged yet', () => {
    expect(periodsSince(null, d('2026-12-03'), sched('daily'))).toEqual([{ start: '2026-12-01', end: '2026-12-31' }]);
  });
  it('crosses years and respects the cap', () => {
    const list = periodsSince('2020-01-01', d('2026-12-03'), sched('daily'), 24);
    expect(list).toHaveLength(24);
    expect(list[12]).toEqual({ start: '2025-12-01', end: '2025-12-31' });
  });
});
