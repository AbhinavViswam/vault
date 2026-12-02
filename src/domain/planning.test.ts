import { describe, expect, it } from '@jest/globals';

import {
  billDueDates,
  billStatus,
  dueLabel,
  goalProgress,
  percentChange,
  weekRange,
} from './planning';

describe('billDueDates', () => {
  it('finds the occurrence inside a pay cycle', () => {
    expect(billDueDates(5, '2026-11-25', '2026-12-24')).toEqual(['2026-12-05']);
    expect(billDueDates(28, '2026-11-25', '2026-12-24')).toEqual(['2026-11-28']);
  });
  it('clamps day 31 to short months', () => {
    expect(billDueDates(31, '2027-02-01', '2027-02-28')).toEqual(['2027-02-28']);
  });
  it('lists several months', () => {
    expect(billDueDates(10, '2026-12-01', '2027-02-15')).toEqual(['2026-12-10', '2027-01-10', '2027-02-10']);
  });
});

describe('billStatus / dueLabel', () => {
  const today = '2026-12-05';
  it('statuses', () => {
    expect(billStatus('2026-12-01', true, today)).toBe('paid');
    expect(billStatus('2026-12-01', false, today)).toBe('overdue');
    expect(billStatus('2026-12-05', false, today)).toBe('due-today');
    expect(billStatus('2026-12-08', false, today)).toBe('due-soon');
    expect(billStatus('2026-12-20', false, today)).toBe('upcoming');
  });
  it('labels', () => {
    expect(dueLabel('2026-12-06', today)).toBe('Due tomorrow');
    expect(dueLabel('2026-12-02', today)).toBe('Overdue by 3 days');
    expect(dueLabel('2026-12-15', today)).toBe('Due in 10 days');
  });
});

describe('goalProgress', () => {
  it('Goa trip: ₹18,600 of ₹30,000', () => {
    const p = goalProgress(3_000_000, 1_860_000, null, '2026-12-02');
    expect(p).toMatchObject({ percent: 62, remaining: 1_140_000, done: false, perMonth: null });
  });
  it('per-month amount to hit a date', () => {
    const p = goalProgress(3_000_000, 1_860_000, '2027-06-01', '2026-12-02');
    expect(p.monthsLeft).toBe(6);
    expect(p.perMonth).toBe(190_000);
  });
  it('done and over-saved', () => {
    expect(goalProgress(100_000, 150_000, null, '2026-12-02')).toMatchObject({ percent: 100, done: true, remaining: 0 });
  });
});

describe('weekRange', () => {
  it('Monday to Sunday', () => {
    expect(weekRange(new Date(2026, 11, 2))).toEqual({ start: '2026-11-30', end: '2026-12-06' });
    expect(weekRange(new Date(2026, 11, 6))).toEqual({ start: '2026-11-30', end: '2026-12-06' });
    expect(weekRange(new Date(2026, 11, 2), -1)).toEqual({ start: '2026-11-23', end: '2026-11-29' });
  });
});

it('percentChange', () => {
  expect(percentChange(1200, 1000)).toBe(20);
  expect(percentChange(500, 0)).toBeNull();
});
