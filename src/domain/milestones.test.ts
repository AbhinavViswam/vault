import { describe, expect, it } from '@jest/globals';

import { findMilestones, unseen } from './milestones';

const fmt = (m: number) => `₹${m / 100}`;
const base = { today: '2026-12-10', goals: [], investments: [], streak: { current: 0 }, fmt };

describe('findMilestones', () => {
  it('celebrates a reached goal only', () => {
    const m = findMilestones({
      ...base,
      goals: [
        { id: 1, name: 'Trip', emoji: '🏖️', target: 1000, saved: 1000 },
        { id: 2, name: 'Bike', emoji: '🏍️', target: 1000, saved: 500 },
      ],
    });
    expect(m.map((x) => x.id)).toEqual(['goal:1']);
  });

  it('celebrates a matured investment', () => {
    const m = findMilestones({
      ...base,
      investments: [{ id: 3, name: 'SBI FD', emoji: '🏦', matured: true, value: 107_186_00, gain: 7_186_00 }],
    });
    expect(m[0].id).toBe('matured:3');
    expect(m[0].message).toContain('earned ₹7186');
  });

  it('keys streaks by start day and picks the highest reached', () => {
    expect(findMilestones({ ...base, streak: { current: 6 } })).toHaveLength(0);
    expect(findMilestones({ ...base, streak: { current: 7 } })[0].id).toBe('streak:7:2026-12-04');
    expect(findMilestones({ ...base, streak: { current: 31 } })[0].id).toBe('streak:30:2026-11-10');
  });
});

it('filters out what was already shown', () => {
  const all = findMilestones({ ...base, streak: { current: 7 } });
  expect(unseen(all, ['streak:7:2026-12-04'])).toHaveLength(0);
});
