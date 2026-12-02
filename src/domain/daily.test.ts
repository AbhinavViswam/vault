import { describe, expect, it } from '@jest/globals';

import { guessCategoryName, parseQuickLog } from './quick-parse';
import { computeStreak, monthGrid } from './streak';

describe('parseQuickLog', () => {
  it('note then amount', () => {
    expect(parseQuickLog('tea 30')).toEqual({ note: 'Tea', amount: 3000, categoryName: 'Food' });
  });
  it('amount first, rupee sign, commas, decimals', () => {
    expect(parseQuickLog('₹1,200 groceries').amount).toBe(120000);
    expect(parseQuickLog('uber 245.5')).toEqual({ note: 'Uber', amount: 24550, categoryName: 'Transport' });
    expect(parseQuickLog('rs.50 auto').amount).toBe(5000);
  });
  it('k shorthand', () => {
    expect(parseQuickLog('rent 9k').amount).toBe(900000);
    expect(parseQuickLog('phone 1.2k').amount).toBe(120000);
  });
  it('uses the last number as the amount', () => {
    expect(parseQuickLog('bus 2 tickets 40')).toMatchObject({ note: 'Bus 2 Tickets', amount: 4000 });
  });
  it('no amount / no note', () => {
    expect(parseQuickLog('coffee').amount).toBeNull();
    expect(parseQuickLog('250')).toEqual({ note: '', amount: 25000, categoryName: null });
  });
  it('history beats keywords', () => {
    const history = [{ note: 'Tea', categoryName: 'Entertainment' }];
    expect(parseQuickLog('tea 30', history).categoryName).toBe('Entertainment');
  });
  it('unknown words have no guess', () => {
    expect(guessCategoryName('random thing')).toBeNull();
  });
});

describe('computeStreak', () => {
  const days = ['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-11-20', '2026-11-21'];
  it('counts through today', () => {
    expect(computeStreak([...days, '2026-12-02'], '2026-12-02')).toEqual({
      current: 5,
      best: 5,
      loggedToday: true,
    });
  });
  it("keeps yesterday's streak alive before today is logged", () => {
    expect(computeStreak(days, '2026-12-02')).toMatchObject({ current: 4, loggedToday: false });
  });
  it('breaks after a missed day', () => {
    expect(computeStreak(days, '2026-12-03').current).toBe(0);
  });
  it('best across month boundary', () => {
    expect(computeStreak(days, '2026-12-03').best).toBe(4);
  });
  it('empty', () => {
    expect(computeStreak([], '2026-12-02')).toEqual({ current: 0, best: 0, loggedToday: false });
  });
});

describe('monthGrid', () => {
  it('starts on Monday and pads', () => {
    const weeks = monthGrid(new Date(2026, 11, 1)); // Dec 2026 starts on a Tuesday
    expect(weeks[0]).toEqual([null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
    expect(weeks.flat().filter(Boolean)).toHaveLength(31);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
  });
});
