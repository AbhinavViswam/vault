import { expect, it } from '@jest/globals';

import { cumulativeByMonth, fillDays, nearestIndex, niceMax } from './charts';

it('fills missing days with zero', () => {
  const days = fillDays('2026-12-02', 3, [{ date: '2026-12-01', total: 500 }]);
  expect(days).toEqual([
    { date: '2026-11-30', total: 0 },
    { date: '2026-12-01', total: 500 },
    { date: '2026-12-02', total: 0 },
  ]);
});

it('builds a running savings total per month', () => {
  const rows = [
    { month: '2026-01', total: 100 },
    { month: '2026-11', total: 50 },
    { month: '2026-12', total: 25 },
  ];
  expect(cumulativeByMonth(rows, '2026-12', 3)).toEqual([
    { month: '2026-10', total: 100 },
    { month: '2026-11', total: 150 },
    { month: '2026-12', total: 175 },
  ]);
});

it('rounds axis maximums', () => {
  expect(niceMax(0)).toBe(1);
  expect(niceMax(730)).toBe(1000);
  expect(niceMax(180)).toBe(200);
  expect(niceMax(2100)).toBe(2500);
});

it('finds the nearest index', () => {
  expect(nearestIndex(0, 300, 7)).toBe(0);
  expect(nearestIndex(300, 300, 7)).toBe(6);
  expect(nearestIndex(160, 300, 7)).toBe(3);
});
