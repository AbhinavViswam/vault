import { describe, expect, it } from '@jest/globals';

import { netWorth, openingFor } from './net-worth';

const K = 100_000; // ₹1,000 in paise

describe('netWorth', () => {
  it('adds up two salaries with savings (the 40k example)', () => {
    const n = netWorth({ opening: 0, totals: { income: 40 * K, expense: 0, saving: 10 * K }, investments: [] });
    expect(n).toMatchObject({ inHand: 30 * K, savings: 10 * K, investments: 0, total: 40 * K });
  });

  it('spending only reduces money in hand', () => {
    const n = netWorth({ opening: 0, totals: { income: 40 * K, expense: 6 * K, saving: 10 * K }, investments: [] });
    expect(n).toMatchObject({ inHand: 24 * K, savings: 10 * K, total: 34 * K });
  });

  it('counts an FD paid from savings once', () => {
    const n = netWorth({
      opening: 0,
      totals: { income: 20 * K, expense: 0, saving: 10 * K },
      investments: [{ status: 'active', renewed: false, invested: 10 * K, fromSavings: 10 * K, value: 1_050_000 }],
    });
    expect(n).toMatchObject({ inHand: 10 * K, savings: 0, investments: 1_050_000, total: 20.5 * K });
  });

  it('an older FD adds to the total without touching this month', () => {
    const n = netWorth({
      opening: 5 * K,
      totals: { income: 0, expense: 0, saving: 0 },
      investments: [{ status: 'active', renewed: false, invested: 18 * K, fromSavings: 0, value: 19 * K }],
    });
    expect(n.total).toBe(24 * K);
  });

  it('a closed FD returns its principal (interest is logged as income separately)', () => {
    const older = netWorth({
      opening: 0,
      totals: { income: 150_000, expense: 0, saving: 0 },
      investments: [{ status: 'closed', renewed: false, invested: 18 * K, fromSavings: 0, value: 0 }],
    });
    expect(older.inHand).toBe(19.5 * K);

    const fromSavings = netWorth({
      opening: 0,
      totals: { income: 0, expense: 0, saving: 10 * K },
      investments: [{ status: 'closed', renewed: false, invested: 10 * K, fromSavings: 10 * K, value: 0 }],
    });
    // The FD's money goes back to Savings; nothing extra in hand.
    expect(fromSavings).toMatchObject({ inHand: -10 * K, savings: 10 * K, total: 0 });
  });

  it('a renewed FD keeps its money inside the new one', () => {
    const n = netWorth({
      opening: 0,
      totals: { income: 10 * K, expense: 0, saving: 10 * K },
      investments: [
        { status: 'closed', renewed: true, invested: 10 * K, fromSavings: 10 * K, value: 0 },
        { status: 'active', renewed: false, invested: 1_070_000, fromSavings: 0, value: 1_070_000 },
      ],
    });
    expect(n).toMatchObject({ inHand: 0, savings: 0, investments: 1_070_000, total: 1_070_000 });
  });
});

it('sets the opening balance from a real bank balance', () => {
  const n = netWorth({ opening: 0, totals: { income: 20 * K, expense: 3 * K, saving: 5 * K }, investments: [] });
  expect(openingFor(50 * K, n.inHandFromLogs)).toBe(38 * K);
});
