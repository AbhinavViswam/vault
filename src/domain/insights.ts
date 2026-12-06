/**
 * Coach v1 — a rule-based insight engine. Every number comes from the user's own data
 * (a `Snapshot` built from SQLite), so answers are exact and work offline.
 * Pure and unit-tested; money is integer minor units, formatted by the caller's `fmt`.
 */

import type { Split } from './budget';
import type { PayFrequency } from './pay';
import { goalProgress } from './planning';

export type Snapshot = {
  today: string;
  cycle: { start: string; end: string };
  cycleDays: number;
  /** Days of the cycle that have started, including today. */
  daysElapsed: number;
  /** Days left including today. */
  daysLeft: number;
  /** Days today's leftover money must last (1 for daily wages). */
  budgetDays: number;
  payFrequency: PayFrequency;
  /** Next expected payday, or null for daily/irregular pay. */
  nextPayday: string | null;
  /** Planned amounts per bucket, or null without a payday plan. */
  plan: Split | null;
  planIncome: number | null;
  /** Actual this cycle, including bill payments. */
  spent: Split;
  unpaidBills: number;
  todayBudget: number | null;
  /** Tomorrow's budget if nothing more is spent today. */
  tomorrowBudget?: number | null;
  todayLeft: number | null;
  spentToday: number;
  streak: { current: number; best: number; loggedToday: boolean };
  /** This cycle's spending per category, largest first. */
  categories: { name: string; total: number }[];
  /** Previous cycle's spending per category over the same number of days. */
  prevCategories: { name: string; total: number }[];
  totalSavedAllTime: number;
  goals: { name: string; emoji: string; target: number; saved: number; targetDate: string | null }[];
  bills: { name: string; amount: number; dueDate: string; paid: boolean }[];
  /** Active investments with today's value. */
  investments: {
    name: string;
    emoji: string;
    invested: number;
    value: number;
    maturityValue: number | null;
    maturityDate: string | null;
    daysToMaturity: number | null;
    estimate: boolean;
  }[];
};

export type Tone = 'good' | 'warn' | 'bad' | 'neutral';
export type Answer = { tone: Tone; lines: string[] };
type Fmt = (minor: number) => string;

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Money left for day-to-day spending this cycle (after unpaid bills). */
export function spendableLeft(s: Snapshot) {
  if (!s.plan) return null;
  return s.plan.needs + s.plan.wants - s.spent.needs - s.spent.wants - s.unpaidBills;
}

/** "cycle" for salaries, "week"/"month" for other pay. */
const periodWord = (s: Snapshot) =>
  s.payFrequency === 'weekly' ? 'week' : 'month';

/** Has a fixed payday (salary or weekly pay). */
const hasPayday = (s: Snapshot) => s.nextPayday !== null;

/**
 * How much of the budget "should" be used by now. With a fixed payday it's the share of the
 * period gone; with daily/irregular pay the budget only holds money already earned, so the
 * warning starts once most of it is gone.
 */
const paceBaseline = (s: Snapshot) => (hasPayday(s) ? pct(s.daysElapsed, s.cycleDays) : 80);

function noPlan(s: Snapshot): Answer {
  if (s.payFrequency === 'monthly') {
    return {
      tone: 'neutral',
      lines: [
        'You haven’t planned this month’s salary yet, so I don’t know your budget.',
        'Open Plan → “Salary arrived?” and split it into Needs, Wants and Savings. Then ask me again.',
      ],
    };
  }
  return {
    tone: 'neutral',
    lines: [
      `You haven’t logged any earnings this ${periodWord(s)} yet, so there’s no spending money to budget.`,
      'Each time you get paid, tap + → Income. I’ll split it into Needs, Wants and Savings for you.',
    ],
  };
}

// ── How am I doing? ────────────────────────────────────────────────

export function howAmIDoing(s: Snapshot, fmt: Fmt): Answer {
  if (!s.plan) return noPlan(s);
  const lines: string[] = [];
  const budget = s.plan.needs + s.plan.wants;
  const used = pct(s.spent.needs + s.spent.wants, budget);
  const time = paceBaseline(s);
  const left = spendableLeft(s)!;

  let tone: Tone;
  if (left < 0) {
    tone = 'bad';
    lines.push(`You’ve gone over this ${periodWord(s)}’s spending money by ${fmt(-left)}, with ${plural(s.daysLeft, 'day')} to go.`);
  } else if (used > time + 10) {
    tone = 'warn';
    lines.push(
      hasPayday(s)
        ? `You’ve used ${used}% of your spending money but only ${time}% of the ${periodWord(s)} has passed — a bit fast.`
        : `You’ve already used ${used}% of what you earned this ${periodWord(s)} — slow down a little.`
    );
  } else {
    tone = 'good';
    lines.push(
      hasPayday(s)
        ? `You’ve used ${used}% of your spending money and ${time}% of the ${periodWord(s)} has passed — on track. 👍`
        : `You’ve used ${used}% of what you earned this ${periodWord(s)} — on track. 👍`
    );
  }

  if (s.todayLeft !== null && s.todayBudget !== null) {
    lines.push(
      s.todayLeft >= 0
        ? `Today you can still spend ${fmt(s.todayLeft)} of your ${fmt(s.todayBudget)} budget.`
        : `Today you’re ${fmt(-s.todayLeft)} over your ${fmt(s.todayBudget)} budget — tomorrow’s budget will be a little smaller.`
    );
  }
  if (left > 0) {
    lines.push(
      hasPayday(s)
        ? `${fmt(left)} left for day-to-day spending until payday.`
        : `${fmt(left)} of what you’ve earned is left for day-to-day spending.`
    );
  }
  if (s.unpaidBills > 0) lines.push(`${fmt(s.unpaidBills)} is set aside for bills still to pay.`);
  if (s.planIncome) {
    lines.push(`Savings so far: ${fmt(s.spent.savings)} (${pct(s.spent.savings, s.planIncome)}% of income).`);
  }
  if (s.streak.current >= 3) lines.push(`🔥 ${s.streak.current}-day logging streak — keep it going.`);
  return { tone, lines };
}

// ── Can I buy this? ────────────────────────────────────────────────

export function canIBuy(s: Snapshot, price: number, what: string, fmt: Fmt): Answer {
  const item = what ? `the ${what.toLowerCase()}` : 'it';
  if (!s.plan) return noPlan(s);
  const left = spendableLeft(s)!;
  const wantsLeft = s.plan.wants - s.spent.wants;
  const days = Math.max(1, s.budgetDays);
  const dailyNow = Math.max(0, Math.floor(left / days / 100) * 100);
  const dailyAfter = Math.max(0, Math.floor((left - price) / days / 100) * 100);

  if (s.todayLeft !== null && price <= s.todayLeft) {
    return {
      tone: 'good',
      lines: [
        `Yes — ${fmt(price)} fits in today’s budget.`,
        `You’d still have ${fmt(s.todayLeft - price)} left today.`,
      ],
    };
  }
  if (price <= wantsLeft && price <= left) {
    return {
      tone: 'good',
      lines: [
        `Yes, you can afford ${item} from your Wants money (${fmt(wantsLeft)} left this ${periodWord(s)}).`,
        `It lowers your daily budget from ${fmt(dailyNow)} to ${fmt(dailyAfter)} for the next ${plural(days, 'day')}.`,
        dailyAfter < 10000 ? 'That’s tight — make sure it’s worth it.' : 'Enjoy it guilt-free.',
      ],
    };
  }
  if (price <= left) {
    return {
      tone: 'warn',
      lines: [
        `Only by dipping into your Needs money — your Wants budget has just ${fmt(Math.max(0, wantsLeft))} left.`,
        hasPayday(s)
          ? `Your daily budget would drop to ${fmt(dailyAfter)} until payday.`
          : `Your budget would drop to ${fmt(dailyAfter)} a day.`,
        hasPayday(s)
          ? `If it can wait ${plural(s.daysLeft, 'day')}, buy it from next ${periodWord(s)}’s Wants instead.`
          : 'If it can wait, save up for it from your next few earnings instead.',
      ],
    };
  }

  const short = price - Math.max(0, left);
  const lines = [
    `Not this ${periodWord(s)} — you’d be ${fmt(short)} short after bills.`,
    hasPayday(s) && s.daysLeft > 0
      ? `Payday is ${plural(s.daysLeft, 'day')} away. Plan it into next ${periodWord(s)}’s Wants.`
      : hasPayday(s)
        ? ''
        : 'Put a little aside from each pay until you have it.',
  ];
  const months = s.plan.wants > 0 ? Math.ceil(price / s.plan.wants) : null;
  if (months && months > 1) {
    lines.push(`At your current Wants budget it’s about ${plural(months, 'month')} of saving — maybe make it a goal.`);
  }
  return { tone: 'bad', lines: lines.filter(Boolean) };
}

// ── My savings ─────────────────────────────────────────────────────

export function mySavings(s: Snapshot, fmt: Fmt): Answer {
  const lines = [`You have ${fmt(s.totalSavedAllTime)} saved & invested in total.`];
  if (s.plan) {
    const planned = s.plan.savings;
    lines.push(
      s.spent.savings >= planned
        ? `This ${periodWord(s)}: ${fmt(s.spent.savings)} saved — you hit your ${fmt(planned)} savings plan. 🎉`
        : `This ${periodWord(s)}: ${fmt(s.spent.savings)} of the planned ${fmt(planned)}. ${fmt(planned - s.spent.savings)} still to move aside.`
    );
    if (s.planIncome) lines.push(`Savings rate: ${pct(s.spent.savings, s.planIncome)}% of income.`);
  }
  for (const g of s.goals) {
    const p = goalProgress(g.target, g.saved, g.targetDate, s.today);
    lines.push(
      p.done
        ? `${g.emoji} ${g.name}: reached ${fmt(g.target)}! 🎉`
        : `${g.emoji} ${g.name}: ${p.percent}% (${fmt(g.saved)} of ${fmt(g.target)})` +
            (p.perMonth ? ` — save ${fmt(p.perMonth)}/month to make your date.` : '.')
    );
  }
  if (s.goals.length === 0) lines.push('Tip: create a goal (Savings tab) so your savings have a purpose.');
  if (s.investments.length > 0) {
    const invested = s.investments.reduce((t, i) => t + i.invested, 0);
    const value = s.investments.reduce((t, i) => t + i.value, 0);
    const gain = value - invested;
    lines.push(
      `Investments: ${fmt(invested)} put in, worth about ${fmt(value)} today (${gain >= 0 ? '+' : '−'}${fmt(Math.abs(gain))}).`
    );
    const next = s.investments
      .filter((i) => i.daysToMaturity !== null && i.daysToMaturity >= 0 && i.maturityValue !== null)
      .sort((a, b) => a.daysToMaturity! - b.daysToMaturity!)[0];
    if (next) {
      lines.push(
        `${next.emoji} ${next.name} matures ${next.daysToMaturity === 0 ? 'today' : `in ${plural(next.daysToMaturity!, 'day')}`} — ${fmt(next.maturityValue!)}.`
      );
    }
  }
  const tone: Tone = s.plan && s.spent.savings < s.plan.savings ? 'warn' : 'good';
  return { tone, lines };
}

// ── Where is my money going? ───────────────────────────────────────

export function whereMoneyGoes(s: Snapshot, fmt: Fmt): Answer {
  const total = s.categories.reduce((sum, c) => sum + c.total, 0);
  if (total === 0) {
    return { tone: 'neutral', lines: [`No spending logged this ${periodWord(s)} yet. Use Quick log after every spend.`] };
  }
  const lines = [`You’ve spent ${fmt(total)} this ${periodWord(s)}.`];
  s.categories.slice(0, 3).forEach((c, i) => {
    lines.push(`${['🥇', '🥈', '🥉'][i]} ${c.name}: ${fmt(c.total)} (${pct(c.total, total)}%)`);
  });
  const change = biggestIncrease(s);
  if (change) {
    lines.push(
      `${change.name} is up ${fmt(change.diff)} compared with the same point last ${periodWord(s)}.`
    );
  }
  return { tone: change && change.diff > total * 0.15 ? 'warn' : 'neutral', lines };
}

function biggestIncrease(s: Snapshot) {
  const prev = new Map(s.prevCategories.map((c) => [c.name, c.total]));
  let best: { name: string; diff: number } | null = null;
  for (const c of s.categories) {
    const diff = c.total - (prev.get(c.name) ?? 0);
    if (prev.has(c.name) && diff > 0 && (!best || diff > best.diff)) best = { name: c.name, diff };
  }
  return best;
}

// ── Bills ──────────────────────────────────────────────────────────

export function billsComingUp(s: Snapshot, fmt: Fmt): Answer {
  const unpaid = s.bills.filter((b) => !b.paid);
  if (s.bills.length === 0) {
    return { tone: 'neutral', lines: ['You haven’t added any bills. Add rent, EMIs and recharges in Plan → Bills.'] };
  }
  if (unpaid.length === 0) return { tone: 'good', lines: [`All bills for this ${periodWord(s)} are paid. ✅`] };
  const overdue = unpaid.filter((b) => b.dueDate < s.today);
  const lines = [`${plural(unpaid.length, 'bill')} left this ${periodWord(s)}, ${fmt(unpaid.reduce((t, b) => t + b.amount, 0))} in total:`];
  for (const b of unpaid) {
    const days = Math.round((Date.parse(b.dueDate) - Date.parse(s.today)) / 86_400_000);
    const when = days < 0 ? `overdue by ${plural(-days, 'day')}` : days === 0 ? 'due today' : `due in ${plural(days, 'day')}`;
    lines.push(`• ${b.name} — ${fmt(b.amount)}, ${when}`);
  }
  lines.push('This money is already set aside, so your daily budget accounts for it.');
  return { tone: overdue.length ? 'bad' : 'neutral', lines };
}

// ── Insight cards ──────────────────────────────────────────────────

export type Insight = { emoji: string; text: string; tone: Tone };

/** The single most useful thing to show on Today, in priority order. */
export function topInsight(s: Snapshot, fmt: Fmt): Insight | null {
  const overdue = s.bills.find((b) => !b.paid && b.dueDate < s.today);
  if (overdue) return { emoji: '⚠️', text: `${overdue.name} (${fmt(overdue.amount)}) is overdue.`, tone: 'bad' };

  if (s.plan) {
    const left = spendableLeft(s)!;
    const used = pct(s.spent.needs + s.spent.wants, s.plan.needs + s.plan.wants);
    const time = paceBaseline(s);
    if (left < 0) return { emoji: '🚨', text: `You’re ${fmt(-left)} over this ${periodWord(s)}’s budget.`, tone: 'bad' };
    if (used > time + 15) {
      return {
        emoji: '🐢',
        text: hasPayday(s)
          ? `Spending is running fast: ${used}% used, ${time}% of the ${periodWord(s)} gone.`
          : `You’ve used ${used}% of what you earned this ${periodWord(s)}.`,
        tone: 'warn',
      };
    }
  }

  const maturing = s.investments.find((i) => i.daysToMaturity !== null && i.daysToMaturity <= 7);
  if (maturing && maturing.maturityValue !== null) {
    const when =
      maturing.daysToMaturity! < 0 ? 'has matured' : maturing.daysToMaturity === 0 ? 'matures today' : `matures in ${plural(maturing.daysToMaturity!, 'day')}`;
    return {
      emoji: maturing.emoji,
      text: `${maturing.name} ${when} — ${fmt(maturing.maturityValue)}. Renew it or move the money to a goal.`,
      tone: 'good',
    };
  }

  const nearGoal = s.goals
    .map((g) => ({ g, p: goalProgress(g.target, g.saved, g.targetDate, s.today) }))
    .find(({ p }) => !p.done && p.percent >= 80);
  if (nearGoal) {
    return {
      emoji: nearGoal.g.emoji,
      text: `${nearGoal.g.name} is ${nearGoal.p.percent}% there — just ${fmt(nearGoal.p.remaining)} to go!`,
      tone: 'good',
    };
  }

  const total = s.categories.reduce((sum, c) => sum + c.total, 0);
  const top = s.categories[0];
  if (top && total > 0 && s.categories.length > 1) {
    return { emoji: '💡', text: `Biggest spend this ${periodWord(s)}: ${top.name} — ${pct(top.total, total)}% of spending.`, tone: 'neutral' };
  }
  if (s.streak.current >= 7) {
    return { emoji: '🔥', text: `${s.streak.current} days logged in a row. That habit is the whole secret.`, tone: 'good' };
  }
  return null;
}

// ── Free text → intent ─────────────────────────────────────────────

export type Intent = 'doing' | 'buy' | 'savings' | 'spending' | 'bills' | 'help';

export function detectIntent(text: string): Intent {
  const t = text.toLowerCase();
  if (/\b(buy|afford|purchase|get (a|an|the)|spend \d)/.test(t) || /\d/.test(t)) return 'buy';
  if (/\b(save|saving|savings|goal|goals|invest|fd|rd|deposit|interest|matur|ppf|sip|mutual)/.test(t)) return 'savings';
  if (/\b(bill|bills|rent|emi|due|recharge)/.test(t)) return 'bills';
  if (/\b(where|spent|spending|biggest|category|categories|money going)/.test(t)) return 'spending';
  if (/\b(how am i|doing|status|on track|budget|today|left)/.test(t)) return 'doing';
  return 'help';
}
