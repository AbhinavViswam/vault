import { FRIENDLY, friendlyFor } from './friendly';
import { describe, expect, it } from '@jest/globals';

import { instantAlerts, limitPerDay, planNotifications, tomorrowBudget, type PlanInput, type Planned } from './notify-plan';

const fmt = (m: number) => `₹${m / 100}`;
const all = { habits: true, spending: true, good: true, money: true, friendly: true };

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
    // The evening reminder always comes — with different words once something is logged.
    const logged = planNotifications(input({ streak: { current: 4, loggedToday: true } }));
    expect(logged.find((n) => n.id === 'log-2026-12-02')?.title).toBe('Anything else today? 🧾');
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
    const list = planNotifications(input({ groups: { habits: false, spending: false, good: false, money: false, friendly: false } }));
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

  it('daily wages: no payday messages, but still a month-end summary about earnings', () => {
    const list = planNotifications(
      input({
        now: new Date(2026, 11, 31, 7),
        today: '2026-12-31',
        daysLeft: 1,
        nextPayday: null,
        payFrequency: 'daily',
        cycleSaved: 500_000,
        cycleIncome: 2_500_000,
      })
    );
    expect(ids(list).some((id) => id.startsWith('payday-') || id.startsWith('lastdays-'))).toBe(false);
    const summary = list.find((n) => n.id === 'summary-2026-12-31');
    expect(summary?.body).toContain('20% of your earnings');
    expect(list.map((n) => `${n.title} ${n.body}`).join(' ')).not.toMatch(/salary|to payday/i);
  });

  it('weekly pay: a payday nudge to log pay, no "3 days to payday"', () => {
    const list = planNotifications(
      input({ nextPayday: '2026-12-04', payFrequency: 'weekly', cycle: { start: '2026-11-27', end: '2026-12-03' }, daysLeft: 2 })
    );
    const payday = list.find((n) => n.id === 'payday-2026-12-04');
    expect(payday?.body).toMatch(/this week’s pay/);
    expect(ids(list).some((id) => id.startsWith('lastdays-') || id.startsWith('summary-'))).toBe(false);
  });

  it('flags a category running hot', () => {
    const list = planNotifications(
      input({ categories: [{ name: 'Food', total: 300_000 }], prevCategories: [{ name: 'Food', total: 150_000 }] })
    );
    expect(list.find((n) => n.id.startsWith('hot-Food'))?.body).toContain('100% more');
  });

  describe('weekly Google Drive backup reminder', () => {
    it('plans a once-a-week reminder on the upcoming Sunday when Drive is not connected', () => {
      // Wed 2 Dec 2026 -> upcoming Sunday is 2026-12-06 at 11:00
      const list = planNotifications(input({ sync: { connected: false, lastSyncAt: null } }));
      const weekly = list.filter((n) => n.id.startsWith('backup-weekly-'));
      expect(weekly).toHaveLength(1);
      expect(weekly[0]).toMatchObject({
        id: 'backup-weekly-2026-12-06',
        group: 'money',
        url: '/settings',
      });
      expect(weekly[0].at.getHours()).toBe(11);
    });

    it('rolls over to next Sunday once Sunday 11 am has passed', () => {
      const list = planNotifications(
        input({ now: new Date(2026, 11, 6, 12, 0), today: '2026-12-06', sync: { connected: false, lastSyncAt: null } })
      );
      expect(ids(list)).toContain('backup-weekly-2026-12-13');
      expect(ids(list)).not.toContain('backup-weekly-2026-12-06');
    });

    it('skips the weekly reminder when Drive auto-sync backed up recently (< 7 days by Sunday)', () => {
      // Synced Wed 2 Dec -> only 4 days old on Sun 6 Dec
      const list = planNotifications(
        input({ sync: { connected: true, lastSyncAt: new Date(2026, 11, 2, 6, 0).toISOString(), autoSync: true } })
      );
      expect(ids(list).some((id) => id.startsWith('backup-weekly-'))).toBe(false);
    });

    it('reminds on Sunday when autoSync is off or sync is 7+ days old by Sunday', () => {
      const autoOff = planNotifications(
        input({ sync: { connected: true, lastSyncAt: new Date(2026, 11, 2, 6, 0).toISOString(), autoSync: false } })
      );
      expect(ids(autoOff)).toContain('backup-weekly-2026-12-06');

      // Synced 2026-11-28 -> 8 days old by Sun 6 Dec, even though < 3 days old on Wed 2 Dec? Wait: Nov 28 is 4 days old on Dec 2,
      // so test on Sunday morning when staleBackupToday would also fire vs 8 days old on next Sunday:
      // Wed Dec 2 with lastSyncAt = Mon Nov 30 is 2 days old on Wed (no staleBackupToday), 6 days on Sun Dec 6;
      // With autoSync off it triggers weekly. With lastSyncAt = Sun Nov 29 10am: 3 days on Wed? Use Sun Nov 29 12pm -> 2.8 days on Wed Dec 2 7am, 7 days on Sun Dec 6 11am? Still < 7.
      // On Mon Nov 30 + autoSync: true, let's check Nov 29 10am on Mon Nov 30:
      const staleBySunday = planNotifications(
        input({
          now: new Date(2026, 11, 2, 7, 0),
          today: '2026-12-02',
          sync: { connected: true, lastSyncAt: new Date(2026, 10, 29, 11, 0).toISOString(), autoSync: true },
        })
      );
      // 2.83 days on Dec 2 7am (so no backup-2026-12-02 today), 7 days by Sun Dec 6 11am!
      expect(ids(staleBySunday)).toContain('backup-weekly-2026-12-06');
    });

    it('does not duplicate backup reminders on the same Sunday when stale alert already fires', () => {
      const sundayStale = planNotifications(
        input({
          now: new Date(2026, 11, 6, 7, 0),
          today: '2026-12-06',
          sync: { connected: true, lastSyncAt: new Date(2026, 11, 1, 7, 0).toISOString(), autoSync: false },
        })
      );
      expect(ids(sundayStale)).toContain('backup-2026-12-06');
      expect(ids(sundayStale)).not.toContain('backup-weekly-2026-12-06');
    });
  });
});

describe('friendly nudges', () => {
  it('one a day at noon, outside the 3-a-day limit, switchable', () => {
    // Already 3 sent today — the friendly nudge still comes.
    const list = planNotifications(input({ sentToday: 3 }));
    const f = list.find((n) => n.id === 'friendly-2026-12-02');
    expect(f?.at.getHours()).toBe(12);
    expect(f?.group).toBe('friendly');
    expect(list.filter((n) => n.id.startsWith('friendly-')).length).toBe(2); // today + tomorrow
    const off = planNotifications(input({ groups: { ...all, friendly: false } }));
    expect(off.some((n) => n.id.startsWith('friendly-'))).toBe(false);
  });

  it('a different message each day, cycling through all of them', () => {
    expect(friendlyFor('2026-12-02')).not.toEqual(friendlyFor('2026-12-03'));
    const seen = new Set<string>();
    for (let d = 1; d <= FRIENDLY.length; d++) seen.add(friendlyFor(`2027-01-${String(d).padStart(2, '0')}`).title);
    expect(seen.size).toBe(FRIENDLY.length);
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
  expect(tomorrowBudget({ customDaily: null, todayBudget: 50_000, daysLeft: 10, spentToday: 20_000 })).toBe(53_300); // whole rupees, like Today
  // When Today's own figure is passed in, the notification uses exactly that.
  expect(tomorrowBudget({ customDaily: null, todayBudget: 50_000, daysLeft: 10, spentToday: 0, tomorrowBudget: 50_000 })).toBe(50_000);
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
