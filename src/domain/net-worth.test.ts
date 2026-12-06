import { describe, expect, it } from '@jest/globals';

import { netWorth, openingFor } from './net-worth';
import { potExtra, potSummary, type PotFlow } from './pots';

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

  it('an RD of ₹5,000/month moves money from hand into the RD — total stays the same (H5)', () => {
    // ₹50,000 in hand, 3 instalments paid (₹15,000), RD worth ₹15,100 with interest.
    const active = netWorth({
      opening: 50 * K,
      totals: { income: 0, expense: 0, saving: 0 },
      investments: [{ status: 'active', renewed: false, invested: 15 * K, fromSavings: 0, value: 1_510_000, fromHand: 15 * K }],
    });
    expect(active).toMatchObject({ inHand: 35 * K, investments: 1_510_000, total: 5_010_000 });

    // Closed after 12 instalments: principal comes back to hand (interest is logged as income).
    const closed = netWorth({
      opening: 50 * K,
      totals: { income: 0, expense: 0, saving: 0 },
      investments: [{ status: 'closed', renewed: false, invested: 60 * K, fromSavings: 0, value: 0, fromHand: 60 * K }],
    });
    expect(closed).toMatchObject({ inHand: 50 * K, investments: 0, total: 50 * K });

    // Renewed: the money stays invested, out of hand.
    const renewed = netWorth({
      opening: 50 * K,
      totals: { income: 0, expense: 0, saving: 0 },
      investments: [
        { status: 'closed', renewed: true, invested: 60 * K, fromSavings: 0, value: 0, fromHand: 60 * K },
        { status: 'active', renewed: false, invested: 60 * K, fromSavings: 0, value: 60 * K },
      ],
    });
    expect(renewed).toMatchObject({ inHand: -10 * K, investments: 60 * K, total: 50 * K });
  });
});

it('sets the opening balance from a real bank balance', () => {
  const n = netWorth({ opening: 0, totals: { income: 20 * K, expense: 3 * K, saving: 5 * K }, investments: [] });
  expect(openingFor(50 * K, n.inHandFromLogs)).toBe(38 * K);
});

it('pot withdrawals move money back to hand; pot interest adds to savings', () => {
  const n = netWorth({
    opening: 0,
    totals: { income: 20 * K, expense: 0, saving: 10 * K },
    investments: [],
    pots: { withdrawals: 3 * K, extra: 50_000 },
  });
  expect(n).toMatchObject({ inHand: 13 * K, savings: 7.5 * K, total: 20.5 * K });
});

describe('no double counting (real scenarios)', () => {
  const potBalanceExtra = (flows: PotFlow[]) => {
    const s = potSummary({ rate_bp: 0, compounding: 'monthly' }, flows, '2026-12-02');
    return { balance: s.balance, extra: potExtra(s, flows, '2026-12-02') };
  };

  it('setup: bank ₹25k (salary included), pot ₹12k, old FD ₹18k, then plan salary with ₹5k aside', () => {
    const pot = potBalanceExtra([{ kind: 'set', date: '2026-12-02', amount: 12 * K }]);
    const totals = { income: 25 * K, expense: 0, saving: 5 * K }; // salary + moved aside
    const fd = { status: 'active' as const, renewed: false, invested: 18 * K, fromSavings: 0, value: 18 * K };
    const before = netWorth({ opening: 0, totals, investments: [fd], pots: { withdrawals: 0, extra: pot.extra } });
    // reapplySetupBalance: In hand = typed balance − moved aside
    const opening = openingFor(25 * K - 5 * K, before.inHandFromLogs);
    const n = netWorth({ opening, totals, investments: [fd], pots: { withdrawals: 0, extra: pot.extra } });
    expect(n).toMatchObject({ inHand: 20 * K, savings: 17 * K, investments: 18 * K });
    // Real money: ₹25k in bank + ₹12k pot + ₹18k FD.
    expect(n.total).toBe(55 * K);
  });

  it('opening an FD with money from a pot moves it, nothing more', () => {
    // Pot had ₹12k; ₹10k FD funded from it = pot withdraw + saving locked in the FD.
    const pot = potBalanceExtra([
      { kind: 'set', date: '2026-12-01', amount: 12 * K },
      { kind: 'withdraw', date: '2026-12-02', amount: 10 * K },
    ]);
    expect(pot.balance).toBe(2 * K);
    const n = netWorth({
      opening: 0,
      totals: { income: 0, expense: 0, saving: 10 * K },
      investments: [{ status: 'active', renewed: false, invested: 10 * K, fromSavings: 10 * K, value: 10 * K }],
      pots: { withdrawals: 10 * K, extra: pot.extra },
    });
    expect(n).toMatchObject({ inHand: 0, savings: 2 * K, investments: 10 * K, total: 12 * K });
  });

  it('moving money between pots or assigning savings to a pot changes nothing', () => {
    const a = potBalanceExtra([
      { kind: 'deposit', date: '2026-12-01', amount: 5 * K },
      { kind: 'transfer-out', date: '2026-12-02', amount: 2 * K },
    ]);
    const b = potBalanceExtra([{ kind: 'transfer-in', date: '2026-12-02', amount: 2 * K }]);
    const n = netWorth({
      opening: 0,
      totals: { income: 20 * K, expense: 0, saving: 5 * K },
      investments: [],
      pots: { withdrawals: 0, extra: a.extra + b.extra },
    });
    expect(n).toMatchObject({ inHand: 15 * K, savings: 5 * K, total: 20 * K });
  });
});
