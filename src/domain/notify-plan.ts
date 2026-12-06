/**
 * Smart notifications: decides WHAT to tell the user and WHEN, from their data.
 * Pure and unit-tested — the scheduling side lives in notifications/reminders.ts.
 *
 * Tone: fun & cheeky. Max 3 a day (bills/maturities due today always get through).
 */
import { friendlyFor } from './friendly';

export type NotifyGroup = 'habits' | 'spending' | 'good' | 'money' | 'friendly';

export type Planned = {
  id: string;
  group: NotifyGroup;
  /** Higher wins when the day is over the limit. */
  priority: number;
  /** Always delivered, even over the daily limit. */
  critical?: boolean;
  at: Date;
  title: string;
  body: string;
  url: string;
};

export const DAILY_LIMIT = 3;
export const STREAK_MILESTONES = [7, 30, 100, 365];

type Split = { needs: number; wants: number; savings: number };

export type PlanInput = {
  now: Date;
  /** `YYYY-MM-DD` for `now`. */
  today: string;
  groups: Record<NotifyGroup, boolean>;
  /** Evening log reminder time, `HH:MM`. */
  logTime: string;
  cycle: { start: string; end: string };
  /** Days left in the cycle including today. */
  daysLeft: number;
  /** First day of the next cycle (payday), or null for daily/irregular pay. */
  nextPayday: string | null;
  /** How the user gets paid (missing = monthly salary). */
  payFrequency?: 'monthly' | 'weekly' | 'daily' | 'irregular';
  todayBudget: number | null;
  /** Tomorrow's budget if nothing more is spent today (same maths as Today's screen). */
  tomorrowBudget?: number | null;
  todayLeft: number | null;
  spentToday: number;
  customDaily: number | null;
  /** Yesterday's daily budget vs spend, if it was in this cycle. */
  yesterday: { budget: number; spent: number } | null;
  streak: { current: number; loggedToday: boolean };
  plan: Split | null;
  spent: Split;
  /** This cycle vs the same days of the previous cycle. */
  categories: { name: string; total: number }[];
  prevCategories: { name: string; total: number }[];
  bills: { name: string; amount: number; dueDate: string; paid: boolean }[];
  maturities: { id: number; name: string; date: string; value: number }[];
  /** Mutual funds/gold whose value hasn't been updated for 30+ days. */
  staleValues: number;
  /** Week so far (Mon–today) for the Sunday recap. */
  week: { daysLogged: number; daysOnBudget: number; spent: number };
  /** This cycle's savings (for the payday-eve summary). */
  cycleSaved: number;
  cycleIncome: number | null;
  sync: { connected: boolean; lastSyncAt: string | null; autoSync?: boolean };
  /** Notifications already sent today (instant alerts). */
  sentToday: number;
  fmt: (minor: number) => string;
};

// ── Date helpers (local time) ─────────────────────────────────────

function parse(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export function isoDay(d: Date) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function addDays(iso: string, n: number) {
  const d = parse(iso);
  return isoDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
}
function at(iso: string, hour: number, minute = 0) {
  const d = parse(iso);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour, minute);
}
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** Planned notifications for today and the next two days, already limited per day. */
export function planNotifications(input: PlanInput): Planned[] {
  const { today, groups, fmt } = input;
  const out: Planned[] = [];
  const tomorrow = addDays(today, 1);
  const [logH, logM] = input.logTime.split(':').map(Number);
  const isPayday = (d: string) => d === input.nextPayday;

  // ── Daily habits + good news: the 9 am message ──────────────────
  for (const day of [today, tomorrow]) {
    if (isPayday(day)) continue; // the payday message takes the morning
    const budget = day === today ? input.todayBudget : tomorrowBudget(input);
    if (budget === null || !groups.habits) continue;
    const savedYesterday =
      day === today && groups.good && input.yesterday && input.yesterday.spent < input.yesterday.budget
        ? input.yesterday.budget - input.yesterday.spent
        : 0;
    out.push({
      id: `morning-${day}`,
      group: savedYesterday ? 'good' : 'habits',
      priority: 3,
      at: at(day, 9),
      title: savedYesterday ? `Look at you, saving ${fmt(savedYesterday)} yesterday 😎` : `${fmt(budget)} to play with today ☀️`,
      body: savedYesterday
        ? `Today you’ve got ${fmt(budget)}. Keep the streak of good decisions going.`
        : day === today
          ? input.nextPayday
            ? `${plural(input.daysLeft, 'day')} to payday. Spend it like you mean it — but not all of it 😉`
            : 'That’s from what you’ve earned so far. Spend it like you mean it — but not all of it 😉'
          : 'Fresh day, fresh budget. Your future self is watching 👀',
      url: '/',
    });
  }

  // ── Daily habits: evening log reminder + streak at risk ─────────
  if (groups.habits) {
    // Every evening, logged or not (owner's choice) — and never dropped by the 3-a-day limit.
    for (const day of [today, tomorrow]) {
      const logged = day === today && input.streak.loggedToday;
      out.push({
        id: `log-${day}`,
        group: 'habits',
        priority: 4,
        critical: true,
        at: at(day, logH, logM),
        title: logged ? 'Anything else today? 🧾' : 'Spent anything today? 🧾',
        body: logged
          ? 'Nice logging today. Missed a tea, an auto or a quick UPI? Add it before bed.'
          : 'Tea, auto, that “small” online order… log it in 5 seconds before it escapes your memory.',
        url: '/quick-log',
      });
    }
    // Streak at risk: tonight if nothing logged; tomorrow night assuming it stays alive.
    const streakTonight = input.streak.loggedToday ? 0 : input.streak.current;
    if (streakTonight >= 3) {
      out.push({
        id: `streak-${today}`,
        group: 'habits',
        priority: 5,
        at: at(today, 22, 30),
        title: `Your ${streakTonight}-day streak is about to ghost you 🔥`,
        body: 'Log one thing (or check in) before midnight to keep it alive.',
        url: '/quick-log',
      });
    }
    const streakTomorrow = input.streak.loggedToday ? input.streak.current : 0;
    if (streakTomorrow >= 3) {
      out.push({
        id: `streak-${tomorrow}`,
        group: 'habits',
        priority: 5,
        at: at(tomorrow, 22, 30),
        title: `Your ${streakTomorrow + 1}-day streak needs you 🔥`,
        body: 'Nothing logged today yet. One entry keeps the flame going.',
        url: '/quick-log',
      });
    }
  }

  // ── Spending: category running hot (today, 1 pm) ────────────────
  if (groups.spending) {
    const hot = input.categories
      .map((c) => ({ ...c, prev: input.prevCategories.find((p) => p.name === c.name)?.total ?? 0 }))
      .filter((c) => c.prev > 0 && c.total >= c.prev * 1.4 && c.total - c.prev >= 50_000)
      .sort((a, b) => b.total - b.prev - (a.total - a.prev))[0];
    if (hot) {
      out.push({
        id: `hot-${hot.name}-${input.cycle.start}`,
        group: 'spending',
        priority: 3,
        at: at(today, 13),
        title: `${hot.name} is on a spree 📈`,
        body: `${fmt(hot.total)} so far — ${pct(hot.total - hot.prev, hot.prev)}% more than this time last month. Maybe cook tonight? 🍳`,
        url: '/plan',
      });
    }
  }

  // ── Payday & money ──────────────────────────────────────────────
  if (groups.money) {
    for (const day of [today, tomorrow, addDays(today, 2)]) {
      if (isPayday(day)) {
        const weekly = input.payFrequency === 'weekly';
        out.push({
          id: `payday-${day}`,
          group: 'money',
          priority: 5,
          at: at(day, 9),
          title: 'Payday! 💰 Before you do anything silly…',
          body: weekly
            ? 'Log this week’s pay first — Vault puts your savings aside before the shopping cart wakes up.'
            : 'Plan your salary first: savings go aside before the shopping cart wakes up.',
          url: '/payday',
        });
      }
    }
    // "3 days to payday" only makes sense for a monthly salary.
    const lastDays = input.nextPayday && (input.payFrequency ?? 'monthly') === 'monthly' ? addDays(input.nextPayday, -3) : null;
    if (lastDays && (lastDays === today || lastDays === tomorrow) && input.todayLeft !== null) {
      const left = input.plan ? Math.max(0, input.plan.needs + input.plan.wants - input.spent.needs - input.spent.wants) : null;
      out.push({
        id: `lastdays-${lastDays}`,
        group: 'money',
        priority: 3,
        at: at(lastDays, 12),
        title: '3 days to payday ⏳',
        body: left !== null ? `${fmt(left)} left to last. Easy does it — the finish line is close.` : 'Almost there. Go easy on the wallet till payday.',
        url: '/plan',
      });
    }

    for (const b of input.bills) {
      if (b.paid) continue;
      for (const [day, early] of [
        [addDays(b.dueDate, -2), true],
        [b.dueDate, false],
      ] as const) {
        // Bills/maturities are planned weeks ahead so they arrive even if the app isn't opened.
        if (day < today) continue;
        out.push({
          id: `bill-${b.name}-${b.dueDate}-${early ? 'early' : 'due'}`,
          group: 'money',
          priority: early ? 4 : 6,
          critical: !early,
          at: at(day, 10),
          title: early ? `${b.name} is coming for you in 2 days 📅` : `${b.name} is due today! 🚨`,
          body: early ? `${fmt(b.amount)} — make sure it’s there.` : `${fmt(b.amount)}. Pay it, then mark it paid in Vault so your budget stays honest.`,
          url: '/bills',
        });
      }
    }

    for (const m of input.maturities) {
      for (const [day, week] of [
        [addDays(m.date, -7), true],
        [m.date, false],
      ] as const) {
        // Bills/maturities are planned weeks ahead so they arrive even if the app isn't opened.
        if (day < today) continue;
        out.push({
          id: `maturity-${m.id}-${week ? 'week' : 'day'}`,
          group: 'money',
          priority: week ? 4 : 6,
          critical: !week,
          at: at(day, 10),
          title: week ? `${m.name} matures in a week 🏦` : `${m.name} matured today! 🎉`,
          body: week ? `About ${fmt(m.value)} incoming. Renew it or plan where it goes?` : `${fmt(m.value)} is ready. Open Vault to renew it or take the money.`,
          url: `/investment?id=${m.id}`,
        });
      }
    }

    if (input.staleValues > 0 && parse(today).getDate() === 1) {
      out.push({
        id: `values-${today}`,
        group: 'money',
        priority: 2,
        at: at(today, 11),
        title: 'How are your funds doing? 📈',
        body: `${plural(input.staleValues, 'investment')} hasn’t been updated in a month. Pop in the latest value to see real gains.`,
        url: '/goals',
      });
    }

    let staleBackupToday = false;
    if (input.sync.connected && input.sync.lastSyncAt) {
      const days = (input.now.getTime() - new Date(input.sync.lastSyncAt).getTime()) / 86_400_000;
      if (days >= 3) {
        staleBackupToday = true;
        out.push({
          id: `backup-${today}`,
          group: 'money',
          priority: 4,
          at: at(today, 18),
          title: 'Your backup is napping 😴',
          body: `Google Drive hasn’t synced in ${Math.floor(days)} days. Open Vault and tap Sync now.`,
          url: '/settings',
        });
      }
    }

    // Weekly Google Drive backup reminder (next upcoming Sunday at 11 am, so it still fires if the app isn't opened that day).
    for (let offset = 0; offset <= 7; offset++) {
      const sunday = addDays(today, offset);
      if (parse(sunday).getDay() !== 0) continue;
      const fireAt = at(sunday, 11);
      if (fireAt.getTime() <= input.now.getTime() + 60_000) continue;
      const skipDuplicateToday = sunday === today && staleBackupToday;
      const daysSinceSync = input.sync.lastSyncAt
        ? (fireAt.getTime() - new Date(input.sync.lastSyncAt).getTime()) / 86_400_000
        : Infinity;
      const needsWeeklyNudge =
        !input.sync.connected || input.sync.autoSync === false || daysSinceSync >= 7;
      if (!skipDuplicateToday && needsWeeklyNudge) {
        out.push({
          id: `backup-weekly-${sunday}`,
          group: 'money',
          priority: 3,
          at: fireAt,
          title: input.sync.connected ? 'Weekly Google Drive backup ☁️' : 'Back up Vault to Google Drive ☁️',
          body: input.sync.connected
            ? 'Time for your weekly backup check. Open Settings and tap Sync now so nothing gets lost.'
            : 'Keep your budget, savings & FDs safe if you lose or switch your phone. Connect Google Drive in Settings.',
          url: '/settings',
        });
      }
      break;
    }

    // Win-back: replanned every time the app opens, so it only fires after 3 quiet days.
    const back = addDays(today, 3);
    out.push({
      id: `winback-${back}`,
      group: 'money',
      priority: 2,
      at: at(back, 19),
      title: 'Psst… your money missed you 👋',
      body: 'It’s been 3 days. Catch up in a minute before the receipts pile up.',
      url: '/quick-log',
    });
  }

  // ── Good news ───────────────────────────────────────────────────
  if (groups.good) {
    for (const day of [today, tomorrow]) {
      if (parse(day).getDay() !== 0) continue; // Sunday
      const w = input.week;
      out.push({
        id: `week-${day}`,
        group: 'good',
        priority: 3,
        at: at(day, 19),
        title: w.daysOnBudget >= 5 ? `${w.daysOnBudget} of 7 days on budget 🌟 Who even are you?` : 'Your week, in 30 seconds 📊',
        body:
          w.daysOnBudget >= 5
            ? 'That’s a seriously good week. Go admire your numbers.'
            : 'See what came in, what went out, and how many days you kept it together.',
        url: '/week',
      });
    }
    // Month-end summary: the eve of a salary payday, or the last day of the month for daily/irregular
    // pay. Weekly pay has no monthly summary (the Sunday recap covers it).
    const salary = (input.payFrequency ?? 'monthly') === 'monthly';
    const eve = input.payFrequency === 'weekly' ? null : input.nextPayday ? addDays(input.nextPayday, -1) : input.cycle.end;
    if (eve && (eve === today || eve === tomorrow)) {
      const rate = input.cycleIncome ? pct(input.cycleSaved, input.cycleIncome) : null;
      out.push({
        id: `summary-${eve}`,
        group: 'good',
        priority: 4,
        at: at(eve, 19),
        title: input.cycleSaved > 0 ? `You saved ${fmt(input.cycleSaved)} this month 🎉` : 'Month’s almost done 📅',
        body:
          input.cycleSaved > 0
            ? `${rate !== null ? `That’s ${rate}% of your ${salary ? 'salary' : 'earnings'}. ` : ''}Go see your savings grow — you earned the flex.`
            : salary
              ? 'Payday is tomorrow. Take a peek at where it all went before the new month starts.'
              : 'New month tomorrow. Take a peek at where it all went.',
        url: '/goals',
      });
    }
  }

  // ── Friendly nudge: one a day around noon, outside the daily limit ──
  const friendly: Planned[] = [];
  if (groups.friendly) {
    for (const day of [today, tomorrow]) {
      const f = friendlyFor(day);
      friendly.push({ id: `friendly-${day}`, group: 'friendly', priority: 1, at: at(day, 12), ...f });
    }
  }

  const soon = (n: Planned) => n.at.getTime() > input.now.getTime() + 60_000;
  return [...limitPerDay(out.filter(soon), input.today, input.sentToday), ...friendly.filter(soon)].sort(
    (a, b) => a.at.getTime() - b.at.getTime()
  );
}

/** Estimate of tomorrow's daily budget if nothing else is spent today. */
export function tomorrowBudget(
  input: Pick<PlanInput, 'customDaily' | 'todayBudget' | 'daysLeft' | 'spentToday' | 'tomorrowBudget'>
) {
  // Worked out by Today's own maths when available, so the notification matches the screen.
  if (input.tomorrowBudget !== undefined) return input.tomorrowBudget;
  if (input.customDaily !== null) return input.customDaily;
  if (input.todayBudget === null || input.daysLeft <= 1) return null;
  return Math.max(0, Math.floor((input.todayBudget * input.daysLeft - input.spentToday) / (input.daysLeft - 1) / 100) * 100);
}

/** Keeps at most DAILY_LIMIT per day (critical ones always), highest priority first. */
export function limitPerDay(list: Planned[], today: string, sentToday: number) {
  const byDay = new Map<string, Planned[]>();
  for (const n of list) {
    const d = isoDay(n.at);
    byDay.set(d, [...(byDay.get(d) ?? []), n]);
  }
  const kept: Planned[] = [];
  for (const [day, items] of byDay) {
    let room = DAILY_LIMIT - (day === today ? sentToday : 0);
    const sorted = [...items].sort((a, b) => Number(!!b.critical) - Number(!!a.critical) || b.priority - a.priority);
    for (const n of sorted) {
      if (n.critical) kept.push(n);
      else if (room > 0) kept.push(n);
      else continue;
      room -= 1;
    }
  }
  return kept.sort((a, b) => a.at.getTime() - b.at.getTime());
}

// ── Instant alerts (right after something is logged) ──────────────

export type InstantInput = {
  today: string;
  cycleStart: string;
  groups: Record<NotifyGroup, boolean>;
  todayBudget: number | null;
  spentToday: number;
  plan: Split | null;
  spent: Split;
  /** Expenses created in the last few minutes. */
  recentExpenses: { id: number; amount: number; category: string }[];
  goals: { id: number; name: string; target: number; saved: number }[];
  streak: { current: number; loggedToday: boolean };
  /** Keys already alerted (persisted). */
  alerted: Set<string>;
  fmt: (minor: number) => string;
};

export type Instant = { key: string; group: NotifyGroup; title: string; body: string; url: string };

export function instantAlerts(input: InstantInput): Instant[] {
  const { fmt, groups, alerted } = input;
  const out: Instant[] = [];
  const add = (n: Instant) => {
    if (!alerted.has(n.key)) out.push(n);
  };

  if (groups.spending) {
    if (input.todayBudget !== null && input.todayBudget > 0 && input.spentToday > input.todayBudget) {
      add({
        key: `over-${input.today}`,
        group: 'spending',
        title: 'Budget busted 💸',
        body: `${fmt(input.spentToday)} spent today vs ${fmt(input.todayBudget)}. Your wallet would like a little lie-down.`,
        url: '/',
      });
    }
    if (input.plan) {
      for (const b of ['needs', 'wants'] as const) {
        const p = pct(input.spent[b], input.plan[b]);
        const label = b === 'needs' ? 'Needs' : 'Wants';
        if (input.plan[b] <= 0) continue;
        if (p >= 100) {
          add({
            key: `${b}100-${input.cycleStart}`,
            group: 'spending',
            title: `${label} budget: all gone 😬`,
            body: `You’ve used ${p}% of ${label}. Anything more comes out of somewhere else — choose wisely.`,
            url: '/plan',
          });
        } else if (p >= 75) {
          add({
            key: `${b}75-${input.cycleStart}`,
            group: 'spending',
            title: `${label} is ${p}% used 👀`,
            body: `${fmt(input.plan[b] - input.spent[b])} left in ${label}. Pace yourself, champ.`,
            url: '/plan',
          });
        }
      }
    }
    const big = Math.max(100_000, 2 * (input.todayBudget ?? 0));
    for (const e of input.recentExpenses) {
      if (e.amount >= big) {
        add({
          key: `big-${e.id}`,
          group: 'spending',
          title: `Whoa, big one! ${fmt(e.amount)} on ${e.category} 🛍️`,
          body: 'Totally fine if it was planned. If not… we saw nothing 🙈 Check how it hits your month.',
          url: '/plan',
        });
      }
    }
  }

  if (groups.good) {
    for (const g of input.goals) {
      if (g.target <= 0 || g.saved >= g.target) continue; // 100% has its own celebration
      const p = pct(g.saved, g.target);
      const step = [75, 50, 25].find((s) => p >= s);
      if (step) {
        add({
          key: `goal-${g.id}-${step}`,
          group: 'good',
          title: `${g.name} is ${step}% funded 🎯`,
          body: `${fmt(g.saved)} of ${fmt(g.target)}. Keep feeding it — it’s getting real!`,
          url: '/goals',
        });
      }
    }
  }

  if (groups.habits && input.streak.loggedToday && STREAK_MILESTONES.includes(input.streak.current)) {
    const startedOn = addDays(input.today, -(input.streak.current - 1));
    add({
      key: `streak-${input.streak.current}-${startedOn}`,
      group: 'habits',
      title: `${input.streak.current}-day streak! 🔥🔥`,
      body: 'You’re officially someone who tracks their money. Rare breed.',
      url: '/streak',
    });
  }
  return out;
}
