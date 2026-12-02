import { expect, it } from '@jest/globals';

import { formatCompact } from './money';

it('formats compact INR amounts', () => {
  const f = (rupees: number) => formatCompact(rupees * 100, 'INR').replace(/[^\d.KLCr−]/g, '');
  expect(f(950)).toBe('950');
  expect(f(25_800)).toBe('25.8K');
  expect(f(1_20_000)).toBe('1.2L');
  expect(f(3_40_00_000)).toBe('3.4Cr');
  expect(f(-25_800)).toBe('−25.8K');
  expect(formatCompact(2_580_000, 'INR')).toContain('25.8K');
});
