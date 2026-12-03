import { describe, expect, it } from '@jest/globals';

import {
  billsComingUp,
  canIBuy,
  detectIntent,
  howAmIDoing,
  mySavings,
  topInsight,
  whereMoneyGoes,
  type Snapshot,
} from './insights';

const fmt = (minor: number) => `₹${minor / 100}`;

/** ₹30,000 salary, 50/30/20, day 10 of a 30-day cycle. */
function snap(overrides: Partial<Snapshot> = {}): Snapshot {
  return {
    today: '2026-12-10',
    cycle: { start: '2026-12-01', end: '2026-12-30' },
    cycleDays: 30,
    daysElapsed: 10,
    daysLeft: 21,
    budgetDays: 21,
    payFrequency: 'monthly',
    nextPayday: '2026-12-31',
    plan: { needs: 1_500_000, wants: 900_000, savings: 600_000 },
    planIncome: 3_000_000,
    spent: { needs: 500_000, wants: 300_000, savings: 600_000 },
    unpaidBills: 0,
    todayBudget: 70_000,
    todayLeft: 40_000,
    spentToday: 30_000,
    streak: { current: 10, best: 10, loggedToday: true },
    categories: [
      { name: 'Food', total: 300_000 },
      { name: 'Groceries', total: 250_000 },
      { name: 'Transport', total: 250_000 },
    ],
    prevCategories: [
      { name: 'Food', total: 150_000 },
      { name: 'Groceries', total: 260_000 },
    ],
    totalSavedAllTime: 1_860_000,
    goals: [{ name: 'Goa Trip', emoji: '🏖️', target: 3_000_000, saved: 1_860_000, targetDate: null }],
    bills: [],
    investments: [],
    ...overrides,
  };
}

describe('howAmIDoing', () => {
  it('on track', () => {
    const a = howAmIDoing(snap(), fmt);
    expect(a.tone).toBe('good');
    expect(a.lines[0]).toContain('33%');
    expect(a.lines.join(' ')).toContain('₹400 of your ₹700');
  });
  it('spending too fast', () => {
    expect(howAmIDoing(snap({ spent: { needs: 1_000_000, wants: 600_000, savings: 0 } }), fmt).tone).toBe('warn');
  });
  it('over budget', () => {
    expect(howAmIDoing(snap({ spent: { needs: 1_600_000, wants: 900_000, savings: 0 } }), fmt).tone).toBe('bad');
  });
  it('no plan', () => {
    expect(howAmIDoing(snap({ plan: null }), fmt).lines[0]).toContain('haven’t planned');
  });
});

describe('canIBuy', () => {
  it('fits today', () => {
    expect(canIBuy(snap(), 20_000, 'tea', fmt)).toMatchObject({ tone: 'good' });
  });
  it('from wants, shows new daily budget', () => {
    const a = canIBuy(snap(), 200_000, 'shoes', fmt);
    expect(a.tone).toBe('good');
    expect(a.lines.join(' ')).toContain('Wants');
  });
  it('dips into needs', () => {
    expect(canIBuy(snap(), 1_000_000, 'phone', fmt).tone).toBe('warn');
  });
  it('too expensive', () => {
    const a = canIBuy(snap(), 5_000_000, 'bike', fmt);
    expect(a.tone).toBe('bad');
    expect(a.lines[0]).toContain('short');
  });
  it('accounts for unpaid bills', () => {
    // Spendable left = 2,400k − 800k − 1,500k bills = 100k → ₹2,000 phone is short.
    expect(canIBuy(snap({ unpaidBills: 1_500_000 }), 200_000, 'phone', fmt).tone).toBe('bad');
  });
});

describe('mySavings', () => {
  it('lists saved & invested total, goals and plan', () => {
    const a = mySavings(snap(), fmt);
    expect(a.lines[0]).toBe('You have ₹18600 saved & invested in total.');
    expect(a.lines.join(' ')).toContain('62%');
    expect(a.lines.join(' ')).toContain('hit your');
  });
});

describe('investments', () => {
  const fd = {
    name: 'SBI FD',
    emoji: '🏦',
    invested: 10_000_000,
    value: 10_200_000,
    maturityValue: 10_718_600,
    maturityDate: '2026-12-15',
    daysToMaturity: 5,
    estimate: false,
  };
  it('savings answer includes investments', () => {
    const a = mySavings(snap({ investments: [fd] }), fmt);
    expect(a.lines.join(' ')).toContain('worth about ₹102000');
    expect(a.lines.join(' ')).toContain('matures in 5 days');
  });
  it('maturing soon is the top insight', () => {
    expect(topInsight(snap({ investments: [fd] }), fmt)?.text).toContain('SBI FD matures in 5 days');
  });
  it('detects FD questions', () => {
    expect(detectIntent('when does my fd mature')).toBe('savings');
  });
});

describe('whereMoneyGoes', () => {
  it('ranks categories and flags increases', () => {
    const a = whereMoneyGoes(snap(), fmt);
    expect(a.lines[1]).toContain('Food');
    expect(a.lines.join(' ')).toContain('Food is up ₹1500');
  });
  it('nothing logged', () => {
    expect(whereMoneyGoes(snap({ categories: [] }), fmt).lines[0]).toContain('No spending');
  });
});

describe('billsComingUp', () => {
  it('lists unpaid with overdue tone', () => {
    const a = billsComingUp(
      snap({
        bills: [
          { name: 'Rent', amount: 900_000, dueDate: '2026-12-05', paid: false },
          { name: 'Recharge', amount: 29_900, dueDate: '2026-12-18', paid: false },
        ],
      }),
      fmt
    );
    expect(a.tone).toBe('bad');
    expect(a.lines.join(' ')).toContain('overdue by 5 days');
    expect(a.lines.join(' ')).toContain('due in 8 days');
  });
});

describe('topInsight', () => {
  it('overdue bill wins', () => {
    const i = topInsight(snap({ bills: [{ name: 'Rent', amount: 1, dueDate: '2026-12-01', paid: false }] }), fmt);
    expect(i?.tone).toBe('bad');
  });
  it('biggest spend otherwise', () => {
    expect(topInsight(snap({ goals: [] }), fmt)?.text).toContain('Food');
  });
  it('goal almost done', () => {
    const goals = [{ name: 'Bike', emoji: '🏍️', target: 100_000, saved: 90_000, targetDate: null }];
    expect(topInsight(snap({ goals }), fmt)?.text).toContain('90%');
  });
});

it('detectIntent', () => {
  expect(detectIntent('can I buy shoes for 2000?')).toBe('buy');
  expect(detectIntent('how am I doing')).toBe('doing');
  expect(detectIntent('my savings')).toBe('savings');
  expect(detectIntent('where is my money going')).toBe('spending');
  expect(detectIntent('when is rent due')).toBe('bills');
  expect(detectIntent('hello')).toBe('help');
});

describe('daily wages', () => {
  const daily = (o: Partial<Snapshot> = {}) =>
    snap({ payFrequency: 'daily', nextPayday: null, budgetDays: 1, ...o });

  it('asks to log earnings instead of planning a salary', () => {
    const a = howAmIDoing(daily({ plan: null, planIncome: null }), fmt);
    expect(a.lines.join(' ')).toMatch(/logged any earnings this month/);
    expect(a.lines.join(' ')).not.toMatch(/salary/);
  });

  it('never talks about payday', () => {
    const a = howAmIDoing(daily(), fmt);
    expect(a.lines.join(' ')).not.toMatch(/payday/i);
    const b = canIBuy(daily(), 5_000_000, 'phone', fmt);
    expect(b.lines.join(' ')).not.toMatch(/payday/i);
  });
});
