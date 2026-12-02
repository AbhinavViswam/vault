import { describe, expect, it } from '@jest/globals';

import { instantAlerts, limitPerDay, planNotifications, tomorrowBudget, type PlanInput, type Planned } from './notify-plan';

const fmt = (m: number) => `₹${m / 100}`;
const all = { habits: true, spending: true, good: true, money: true };

function input(over: Partial<PlanInput> = {}): PlanInput {
  return {
    now: new Date(2026, 11, 2, 7, 0), // Wed 2 Dec, 7 am
    today: '2026-12-02',
    groups: all,
    logTime: '21:00',
    cycle: { start: '2026-12-01', end: '2026-12-31' },
    daysLeft: 30,
    nextPayday: '2027-01-01',
    todayBudget: 50_000,
    todayLeft: 50_000,
    spentToday: 0,
    customDaily: null,
    yesterday: null,
    streak: { current: 0, loggedToday: false },
    plan: { needs: 1_250_000, wants: 750_000, savings: 500_000 },
    spent: { needs: 0, wants: 0, savings: 500_000 },
    categories: [],
    prevCategories: [],
    bills: [],
    maturities: [],
    staleValues: 0,
    week: { daysLogged: 0, daysOnBudget: 0, spent: 0 },
    cycleSaved: 0,
    cycleIncome: null,
    sync: { connected: false, lastSyncAt: null },
    sentToday: 0,
    fmt,
    ...over,
  };
}
const ids = (list: Planned[]) => list.map((n) => n.id);

describe('planNotifications', () => {
  it('plans the morning budget and evening log reminder', () => {
    const list = planNotifications(input());
    expect(ids(list)).toEqual(expect.arrayContaining(['morning-2026-12-02', 'log-2026-12-02', 'morning-2026-12-03']));
    expect(list.find((n) => n.id === 'morning-2026-12-02')?.title).toContain('₹500');
  });

  it('skips the log reminder once something is logged today', () => {
    expect(ids(planNotifications(input({ streak: { current: 4, loggedToday: true } })))).not.toContain('log-2026-12-02');
  });

  it('warns about a streak only when it is at risk', () => {
    expect(ids(planNotifications(input({ streak: { current: 5, loggedToday: false } })))).toContain('streak-2026-12-02');
    expect(ids(planNotifications(input({ streak: { current: 2, loggedToday: false } })))).not.toContain('streak-2026-12-02');
  });

  it('turns a good yesterday into the morning message', () => {
    const m = planNotifications(input({ yesterday: { budget: 50_000, spent: 38_000 } })).find((n) => n.id === 'morning-2026-12-02');
    expect(m?.title).toContain('₹120');
    expect(m?.group).toBe('good');
  });

  it('respects turned-off groups', () => {
    const list = planNotifications(input({ groups: { habits: false, spending: false, good: false, money: false } }));
    expect(list).toHaveLength(0);
  });

  it('never plans in the past', () => {
    const late = planNotifications(input({ now: new Date(2026, 11, 2, 21, 30) }));
    expect(late.every((n) => n.at.getTime() > new Date(2026, 11, 2, 21, 31).getTime())).toBe(true);
  });

  it('plans payday and the month summary the evening before', () => {
    const list = planNotifications(input({ now: new Date(2026, 11, 31, 7), today: '2026-12-31', daysLeft: 1, cycleSaved: 500_000, cycleIncome: 2_500_000 }));
    expect(ids(list)).toEqual(expect.arrayContaining(['payday-2027-01-01', 'summary-2026-12-31']));
    expect(list.find((n) => n.id === 'summary-2026-12-31')?.body).toContain('20%');
  });

  it('flags a category running hot', () => {
    const list = planNotifications(
      input({ categories: [{ name: 'Food', total: 300_000 }], prevCategories: [{ name: 'Food', total: 150_000 }] })
    );
    expect(list.find((n) => n.id.startsWith('hot-Food'))?.body).toContain('100% more');
  });
});

describe('limitPerDay', () => {
  const n = (id: string, priority: number, critical = false): Planned => ({
    id,
    priority,
    critical,
    group: 'money',
    at: new Date(2026, 11, 2, 10),
    title: id,
    body: '',
    url: '/',
  });
  it('keeps the top 3, plus anything critical', () => {
    const kept = limitPerDay([n('a', 1), n('b', 5), n('c', 3), n('d', 4), n('bill', 6, true)], '2026-12-02', 0);
    expect(ids(kept).sort()).toEqual(['b', 'bill', 'd']);
  });
  it('counts alerts already sent today', () => {
    expect(limitPerDay([n('a', 1), n('b', 5)], '2026-12-02', 2)).toHaveLength(1);
  });
});

it('estimates tomorrow’s budget from what is left', () => {
  expect(tomorrowBudget({ customDaily: null, todayBudget: 50_000, daysLeft: 10, spentToday: 20_000 })).toBe(53_333);
  expect(tomorrowBudget({ customDaily: 30_000, todayBudget: 50_000, daysLeft: 10, spentToday: 0 })).toBe(30_000);
});

describe('instantAlerts', () => {
  const base = {
    today: '2026-12-02',
    cycleStart: '2026-12-01',
    groups: all,
    todayBudget: 50_000,
    spentToday: 0,
    plan: { needs: 1_000_000, wants: 1_000_000, savings: 0 },
    spent: { needs: 0, wants: 0, savings: 0 },
    recentExpenses: [],
    goals: [],
    streak: { current: 0, loggedToday: false },
    alerted: new Set<string>(),
    fmt,
  };
  it('alerts once when the day goes over budget', () => {
    expect(instantAlerts({ ...base, spentToday: 65_000 })[0].key).toBe('over-2026-12-02');
    expect(instantAlerts({ ...base, spentToday: 65_000, alerted: new Set(['over-2026-12-02']) })).toHaveLength(0);
  });
  it('alerts at 75% and 100% of Wants', () => {
    expect(instantAlerts({ ...base, spent: { needs: 0, wants: 800_000, savings: 0 } })[0].key).toBe('wants75-2026-12-01');
    expect(instantAlerts({ ...base, spent: { needs: 0, wants: 1_000_000, savings: 0 } })[0].key).toBe('wants100-2026-12-01');
  });
  it('spots a big spend and goal progress', () => {
    const keys = instantAlerts({
      ...base,
      recentExpenses: [{ id: 9, amount: 400_000, category: 'Shopping' }],
      goals: [{ id: 1, name: 'Trip', target: 100_000, saved: 55_000 }],
    }).map((a) => a.key);
    expect(keys).toEqual(['big-9', 'goal-1-50']);
  });
  it('celebrates streak milestones', () => {
    expect(instantAlerts({ ...base, streak: { current: 7, loggedToday: true } })[0].key).toBe('streak-7-2026-11-26');
  });
});
