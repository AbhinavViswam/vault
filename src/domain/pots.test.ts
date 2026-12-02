import { describe, expect, it } from '@jest/globals';

import { potExtra, potSummary, type PotFlow } from './pots';

const noInterest = { rate_bp: 0, compounding: 'monthly' as const };
const K = 100_000; // ₹1,000

describe('potSummary', () => {
  it('adds deposits and transfers, subtracts withdrawals', () => {
    const flows: PotFlow[] = [
      { kind: 'deposit', date: '2026-10-01', amount: 5 * K },
      { kind: 'deposit', date: '2026-11-01', amount: 5 * K },
      { kind: 'withdraw', date: '2026-11-10', amount: 2 * K },
      { kind: 'transfer-in', date: '2026-11-12', amount: 1 * K },
      { kind: 'transfer-out', date: '2026-11-15', amount: 3 * K },
    ];
    expect(potSummary(noInterest, flows, '2026-12-01')).toEqual({ balance: 6 * K, interest: 0, principal: 6 * K });
  });

  it('a correction replaces everything before it', () => {
    const flows: PotFlow[] = [
      { kind: 'deposit', date: '2026-10-01', amount: 5 * K },
      { kind: 'set', date: '2026-11-01', amount: 12 * K },
      { kind: 'deposit', date: '2026-11-05', amount: 1 * K },
    ];
    expect(potSummary(noInterest, flows, '2026-12-01').balance).toBe(13 * K);
    // …and adds the difference to savings (₹12k real vs ₹5k logged → +₹7k).
    expect(potExtra(potSummary(noInterest, flows, '2026-12-01'), flows, '2026-12-01')).toBe(7 * K);
  });

  it('earns interest from each entry’s date', () => {
    const flows: PotFlow[] = [{ kind: 'deposit', date: '2025-12-01', amount: 10_000_00 }];
    const s = potSummary({ rate_bp: 550, compounding: 'daily' }, flows, '2026-12-01');
    expect(s.balance).toBe(1_056_536); // ₹10,000 at 5.5% daily for a year ≈ ₹10,565
    expect(s.interest).toBe(56_536);
  });

  it('ignores the future', () => {
    const flows: PotFlow[] = [{ kind: 'deposit', date: '2027-01-01', amount: K }];
    expect(potSummary(noInterest, flows, '2026-12-01').balance).toBe(0);
  });
});

it('a deposit made after a same-day correction still counts', () => {
  const flows: PotFlow[] = [
    { kind: 'set', date: '2026-12-02', amount: 12 * K, seq: '2026-12-02T09:00:00Z' },
    { kind: 'deposit', date: '2026-12-02', amount: 1 * K, seq: '2026-12-02T18:00:00Z' },
  ];
  expect(potSummary(noInterest, flows, '2026-12-02').balance).toBe(13 * K);
});

it('same-day correction after an earlier deposit replaces it, and subsequent withdrawals apply', () => {
  const flows: PotFlow[] = [
    { kind: 'deposit', date: '2026-12-02', amount: 5 * K, seq: '2026-12-02T08:00:00Z' },
    { kind: 'set', date: '2026-12-02', amount: 12 * K, seq: '2026-12-02T10:00:00Z' },
    { kind: 'withdraw', date: '2026-12-02', amount: 2 * K, seq: '2026-12-02T15:00:00Z' },
  ];
  expect(potSummary(noInterest, flows, '2026-12-02').balance).toBe(10 * K);
});

it('without timestamps, a same-day correction goes last', () => {
  const flows: PotFlow[] = [
    { kind: 'set', date: '2026-12-02', amount: 12 * K },
    { kind: 'deposit', date: '2026-12-02', amount: 1 * K },
  ];
  expect(potSummary(noInterest, flows, '2026-12-02').balance).toBe(12 * K);
});
