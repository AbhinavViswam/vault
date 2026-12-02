import type { SQLiteDatabase } from 'expo-sqlite';

import { listGoals } from '@/db/goals-repo';
import { listInvestments } from '@/db/investments-repo';
import { getNetWorth } from '@/db/net-worth-repo';
import { getBucketTotals, getPaydayDay } from '@/db/plan-repo';
import { getCategoryBreakdown } from '@/db/repo';
import { useQuery } from '@/db/store';
import { daysBetween, shiftCycle, splitAmounts } from '@/domain/budget';
import type { Snapshot } from '@/domain/insights';
import { KIND_INFO } from '@/domain/investments';
import { loadToday } from '@/hooks/use-today';
import { toISODate } from '@/lib/dates';

/** Everything the coach needs, computed from SQLite in one go. */
export async function loadSnapshot(db: SQLiteDatabase): Promise<Snapshot> {
  const today = toISODate(new Date());
  const t = await loadToday(db, today);
  const { cycle } = t;
  const paydayDay = await getPaydayDay(db);

  const daysElapsed = Math.min(daysBetween(cycle.start, today), daysBetween(cycle.start, cycle.end));
  const prev = shiftCycle(cycle, -1, paydayDay);
  const prevSamePointEnd = toISODate(
    new Date(Number(prev.start.slice(0, 4)), Number(prev.start.slice(5, 7)) - 1, Number(prev.start.slice(8)) + daysElapsed - 1)
  );

  const [plan, spent, categories, prevCategories, worth, goals, investments] = await Promise.all([
    db.getFirstAsync<{ income: number; needs_pct: number; wants_pct: number; savings_pct: number }>(
      'SELECT income, needs_pct, wants_pct, savings_pct FROM budget_plans WHERE cycle_start = ?',
      cycle.start
    ),
    getBucketTotals(db, cycle),
    getCategoryBreakdown(db, 'expense', { from: cycle.start, to: cycle.end }),
    getCategoryBreakdown(db, 'expense', { from: prev.start, to: prevSamePointEnd }),
    getNetWorth(db),
    listGoals(db),
    listInvestments(db),
  ]);

  return {
    today,
    cycle,
    cycleDays: daysBetween(cycle.start, cycle.end),
    daysElapsed,
    daysLeft: Math.max(0, daysBetween(today, cycle.end)),
    plan: plan
      ? splitAmounts(plan.income, { needs: plan.needs_pct, wants: plan.wants_pct, savings: plan.savings_pct })
      : null,
    planIncome: plan?.income ?? null,
    spent,
    unpaidBills: t.allBills.filter((b) => !b.paid).reduce((s, b) => s + b.bill.amount, 0),
    todayBudget: t.budget,
    todayLeft: t.left,
    spentToday: t.spentToday,
    streak: t.streak,
    categories: categories.map((c) => ({ name: c.name, total: c.total })),
    prevCategories: prevCategories.map((c) => ({ name: c.name, total: c.total })),
    // Same as the Savings tab: savings (after withdrawals, incl. pot interest) + investments today.
    totalSavedAllTime: worth.savings + worth.investments,
    goals: goals.map((g) => ({
      name: g.name,
      emoji: g.emoji,
      target: g.target,
      saved: g.saved,
      targetDate: g.target_date,
    })),
    bills: t.allBills.map((b) => ({ name: b.bill.name, amount: b.bill.amount, dueDate: b.dueDate, paid: b.paid })),
    investments: investments.map((i) => ({
      name: i.name,
      emoji: KIND_INFO[i.kind].emoji,
      invested: i.summary.invested,
      value: i.summary.value,
      maturityValue: i.summary.maturityValue,
      maturityDate: i.maturity_date,
      daysToMaturity: i.summary.daysToMaturity,
      estimate: KIND_INFO[i.kind].estimate,
    })),
  };
}

export function useSnapshot() {
  return useQuery(`snapshot:${toISODate(new Date())}`, loadSnapshot);
}
