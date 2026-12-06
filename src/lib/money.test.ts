import { expect, it } from '@jest/globals';

import { formatCompact, isZeroInput, parseMoney } from './money';

it('formats compact INR amounts', () => {
  const f = (rupees: number) => formatCompact(rupees * 100, 'INR').replace(/[^\d.KLCr−]/g, '');
  expect(f(950)).toBe('950');
  expect(f(25_800)).toBe('25.8K');
  expect(f(1_20_000)).toBe('1.2L');
  expect(f(3_40_00_000)).toBe('3.4Cr');
  expect(f(-25_800)).toBe('−25.8K');
  expect(formatCompact(2_580_000, 'INR')).toContain('25.8K');
});

it('rejects absurd amounts and recognises a deliberate zero (L16)', () => {
  expect(parseMoney('99999999999999999')).toBeNull();
  expect(parseMoney('10000000000')).toBe(1_000_000_000_000); // ₹1,000 crore: the limit
  expect(parseMoney('10000000000.01')).toBeNull();
  expect(isZeroInput('0')).toBe(true);
  expect(isZeroInput('0.00')).toBe(true);
  expect(isZeroInput(' 00 ')).toBe(true);
  expect(isZeroInput('0.5')).toBe(false);
  expect(isZeroInput('')).toBe(false);
});
