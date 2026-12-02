import { describe, expect, it } from '@jest/globals';

import {
  cycleFor,
  dailyAllowance,
  daysLeft,
  DEFAULT_SPLIT,
  rebalanceSplit,
  savingsRate,
  shiftCycle,
  splitAmounts,
  suggestedPlanCycle,
  todayBudget,
} from './budget';

const d = (s: string) => {
  const [y, m, day] = s.split('-').map(Number);
  return new Date(y, m - 1, day);
};

describe('cycleFor', () => {
  it('payday 1 = calendar month', () => {
    expect(cycleFor(d('2026-12-15'), 1)).toEqual({ start: '2026-12-01', end: '2026-12-31' });
  });

  it('mid-month payday, before and after payday', () => {
    expect(cycleFor(d('2026-12-20'), 25)).toEqual({ start: '2026-11-25', end: '2026-12-24' });
    expect(cycleFor(d('2026-12-25'), 25)).toEqual({ start: '2026-12-25', end: '2027-01-24' });
  });

  it('clamps payday 31 to short months', () => {
    expect(cycleFor(d('2027-02-28'), 31)).toEqual({ start: '2027-02-28', end: '2027-03-30' });
    expect(cycleFor(d('2027-02-10'), 31)).toEqual({ start: '2027-01-31', end: '2027-02-27' });
  });

  it('crosses the year boundary', () => {
    expect(cycleFor(d('2027-01-03'), 7)).toEqual({ start: '2026-12-07', end: '2027-01-06' });
  });
});

describe('shiftCycle', () => {
  it('moves forward and back', () => {
    const c = cycleFor(d('2026-12-10'), 1);
    expect(shiftCycle(c, 1, 1)).toEqual({ start: '2027-01-01', end: '2027-01-31' });
    expect(shiftCycle(c, -1, 1)).toEqual({ start: '2026-11-01', end: '2026-11-30' });
    expect(shiftCycle(c, -12, 1).start).toBe('2025-12-01');
  });
});

describe('daysLeft', () => {
  const c = { start: '2026-12-01', end: '2026-12-31' };
  it('counts today', () => expect(daysLeft(c, '2026-12-31')).toBe(1));
  it('full cycle before start', () => expect(daysLeft(c, '2026-11-20')).toBe(31));
  it('zero after end', () => expect(daysLeft(c, '2027-01-01')).toBe(0));
});

describe('suggestedPlanCycle', () => {
  it('uses the current cycle mid-month', () => {
    expect(suggestedPlanCycle(d('2026-12-03'), 1).start).toBe('2026-12-01');
  });
  it('treats a salary a few days early as next cycle', () => {
    expect(suggestedPlanCycle(d('2026-12-29'), 1).start).toBe('2027-01-01');
  });
});

describe('splitAmounts', () => {
  it('splits ₹30,000 as 50/30/20', () => {
    expect(splitAmounts(3_000_000, DEFAULT_SPLIT)).toEqual({
      needs: 1_500_000,
      wants: 900_000,
      savings: 600_000,
    });
  });
  it('never loses a paisa to rounding', () => {
    const s = splitAmounts(100_001, { needs: 33, wants: 33, savings: 34 });
    expect(s.needs + s.wants + s.savings).toBe(100_001);
  });
});

describe('rebalanceSplit', () => {
  it('takes extra savings from wants first', () => {
    expect(rebalanceSplit(DEFAULT_SPLIT, 'savings', 30)).toEqual({ needs: 50, wants: 20, savings: 30 });
  });
  it('then from needs when wants runs out', () => {
    expect(rebalanceSplit(DEFAULT_SPLIT, 'savings', 70)).toEqual({ needs: 30, wants: 0, savings: 70 });
  });
  it('gives freed percentage to wants', () => {
    expect(rebalanceSplit(DEFAULT_SPLIT, 'needs', 40)).toEqual({ needs: 40, wants: 40, savings: 20 });
  });
  it('always totals 100', () => {
    for (const v of [0, 13, 55, 100]) {
      const s = rebalanceSplit(DEFAULT_SPLIT, 'wants', v);
      expect(s.needs + s.wants + s.savings).toBe(100);
    }
  });
});

describe('dailyAllowance', () => {
  const plan = splitAmounts(3_000_000, DEFAULT_SPLIT); // needs 15k + wants 9k
  it('spreads what is left over the remaining days', () => {
    expect(dailyAllowance({ plan, spentNeeds: 1_200_000, spentWants: 300_000, daysLeft: 30 })).toBe(30_000);
  });
  it('is zero when overspent or cycle over', () => {
    expect(dailyAllowance({ plan, spentNeeds: 2_500_000, spentWants: 0, daysLeft: 5 })).toBe(0);
    expect(dailyAllowance({ plan, spentNeeds: 0, spentWants: 0, daysLeft: 0 })).toBe(0);
  });
});

it('savingsRate', () => {
  expect(savingsRate(3_000_000, 600_000)).toBe(20);
  expect(savingsRate(0, 100)).toBe(0);
});

describe('todayBudget', () => {
  const plan = splitAmounts(3_000_000, DEFAULT_SPLIT);
  it("ignores today's spends when setting today's budget", () => {
    expect(
      todayBudget({ plan, spentBeforeToday: { needs: 0, wants: 0 }, spentToday: 5_000, daysLeft: 30 })
    ).toEqual({ budget: 80_000, left: 75_000 });
  });
  it('custom daily budget wins', () => {
    expect(
      todayBudget({ plan, spentBeforeToday: { needs: 0, wants: 0 }, spentToday: 3_000, daysLeft: 30, customDaily: 30_000 })
    ).toEqual({ budget: 30_000, left: 27_000 });
  });
  it('sets bills aside first', () => {
    // (24,000 − 9,000 rent) / 30 days = ₹500/day
    expect(
      todayBudget({ plan, spentBeforeToday: { needs: 0, wants: 0 }, spentToday: 0, daysLeft: 30, reserved: 900_000 })
    ).toEqual({ budget: 50_000, left: 50_000 });
  });
  it('no plan and no custom = no budget', () => {
    expect(
      todayBudget({ plan: null, spentBeforeToday: { needs: 0, wants: 0 }, spentToday: 0, daysLeft: 10 })
    ).toEqual({ budget: null, left: null });
  });
});
