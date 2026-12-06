import { describe, expect, it } from '@jest/globals';

import {
  addMonthsISO,
  flowsUntil,
  formatRate,
  formatTerm,
  instalmentsFromHand,
  monthsBetween,
  parseRate,
  summarize,
  valueAt,
  yearsBetween,
  type InvestmentTerms,
} from './investments';

const fd: InvestmentTerms = {
  kind: 'fd',
  amount: 10_000_000, // ₹1,00,000
  rate_bp: 700,
  compounding: 'quarterly',
  start_date: '2026-12-02',
  maturity_date: '2027-12-02',
  current_value: null,
  value_date: null,
};

describe('dates', () => {
  it('adds months with clamping', () => {
    expect(addMonthsISO('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonthsISO('2026-12-02', 12)).toBe('2027-12-02');
  });
  it('counts whole months and years', () => {
    expect(monthsBetween('2026-12-02', '2027-12-01')).toBe(11);
    expect(monthsBetween('2026-12-02', '2027-12-02')).toBe(12);
    expect(yearsBetween('2027-12-02', '2028-12-02')).toBe(1); // across a leap day
    expect(yearsBetween('2026-12-02', '2026-11-01')).toBe(0);
  });
});

describe('fixed deposit', () => {
  it('₹1,00,000 at 7% quarterly for 1 year → ₹1,07,186', () => {
    const s = summarize(fd, [], '2026-12-02');
    expect(Math.round(s.maturityValue! / 100)).toBe(107_186);
    expect(s.value).toBe(10_000_000);
    expect(s.daysToMaturity).toBe(365);
    expect(s.progress).toBe(0);
    expect(s.matured).toBe(false);
  });
  it('grows part-way through and stops at maturity', () => {
    const mid = summarize(fd, [], '2027-06-02');
    expect(mid.value).toBeGreaterThan(10_300_000);
    expect(mid.value).toBeLessThan(10_400_000);
    expect(mid.progress).toBe(50);
    const after = summarize(fd, [], '2029-01-01');
    expect(after.value).toBe(after.maturityValue);
    expect(after.matured).toBe(true);
  });
  it('daily compounding (slice-style savings) ₹10,000 at 5.5% ≈ ₹10,565 in a year', () => {
    const s = summarize({ ...fd, amount: 1_000_000, rate_bp: 550, compounding: 'daily' }, [], '2026-12-02');
    expect(Math.round(s.maturityValue! / 100)).toBe(10_565);
  });
  it('simple interest', () => {
    const s = summarize({ ...fd, compounding: 'simple' }, [], '2026-12-02');
    expect(s.maturityValue).toBe(10_700_000);
  });
  it('not started yet is worth nothing', () => {
    expect(valueAt(fd, [], '2026-11-01')).toEqual({ invested: 0, value: 0 });
  });
});

describe('recurring deposit', () => {
  const rd: InvestmentTerms = { ...fd, kind: 'rd', amount: 500_000, rate_bp: 680 };
  it('₹5,000/month at 6.8% for 12 months ≈ ₹62,240', () => {
    const s = summarize(rd, [], '2026-12-02');
    expect(s.investedAtMaturity).toBe(6_000_000);
    const rupees = s.maturityValue! / 100;
    expect(rupees).toBeGreaterThan(62_200);
    expect(rupees).toBeLessThan(62_280);
  });
  it('counts instalments paid so far', () => {
    expect(flowsUntil(rd, [], '2027-03-01')).toHaveLength(3); // Dec, Jan, Feb
    expect(summarize(rd, [], '2027-03-02').invested).toBe(2_000_000);
  });
});

describe('market-linked with manual value', () => {
  const mf: InvestmentTerms = {
    ...fd,
    kind: 'mf',
    rate_bp: 1200,
    compounding: 'yearly',
    maturity_date: null,
    current_value: 9_000_000,
    value_date: '2027-06-02',
  };
  it('uses the value you entered, plus top-ups after it', () => {
    const s = summarize(mf, [{ date: '2027-06-10', amount: 1_000_000 }], '2027-06-10');
    expect(s.invested).toBe(11_000_000);
    expect(s.value).toBeGreaterThan(10_000_000);
    expect(s.value).toBeLessThan(10_100_000);
    expect(s.gain).toBeLessThan(0);
    expect(s.maturityValue).toBeNull();
  });
});

it('formats and parses', () => {
  expect(formatTerm(12)).toBe('1 year');
  expect(formatTerm(27)).toBe('2 years 3 months');
  expect(parseRate('7.25%')).toBe(725);
  expect(parseRate('abc')).toBeNull();
  expect(formatRate(700)).toBe('7%');
  expect(formatRate(725)).toBe('7.25%');
});

describe('RD/SIP instalments paid from spending money (H5)', () => {
  const rd: InvestmentTerms = { ...fd, kind: 'rd', amount: 500_000, start_date: '2027-01-01', maturity_date: '2028-01-01' };
  it('counts each instalment from the day it was added, up to today', () => {
    // Added on the start date: Jan + Feb + Mar paid by 15 Mar.
    expect(instalmentsFromHand(rd, '2027-01-01', '2027-03-15')).toBe(1_500_000);
    // Added mid-way (10 Feb): January was paid before Vault knew → only Mar.
    expect(instalmentsFromHand(rd, '2027-02-10', '2027-03-15')).toBe(500_000);
    // Stops at maturity: 12 instalments max.
    expect(instalmentsFromHand(rd, '2027-01-01', '2029-01-01')).toBe(6_000_000);
  });
  it('lump-sum kinds never count here (they use "Where did the money come from?")', () => {
    expect(instalmentsFromHand(fd, '2026-12-02', '2027-06-01')).toBe(0);
  });
});
