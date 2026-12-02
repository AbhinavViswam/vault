import type { SQLiteDatabase } from 'expo-sqlite';

import { listBillOccurrences } from '@/db/bills-repo';
import {
  getCheckin,
  getCustomDailyBudget,
  getDiscretionarySpend,
  getSpendOn,
  listLoggedDates,
} from '@/db/daily-repo';
import { getPaydayDay, getPlanForCycle } from '@/db/plan-repo';
import { listTransactions } from '@/db/repo';
import { useQuery } from '@/db/store';
import { cycleFor, daysLeft, splitAmounts, todayBudget } from '@/domain/budget';
import { DUE_SOON_DAYS } from '@/domain/planning';
import { computeStreak } from '@/domain/streak';
import { toISODate } from '@/lib/dates';

export async function loadToday(db: SQLiteDatabase, today: string) {
  const now = new Date();
  const yesterday = toISODate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const paydayDay = await getPaydayDay(db);
  const cycle = cycleFor(now, paydayDay);

  const [plan, customDaily, spentToday, checkin, loggedDates, todayTx, bills] = await Promise.all([
    getPlanForCycle(db, cycle.start),
    getCustomDailyBudget(db),
    getSpendOn(db, today),
    getCheckin(db, today),
    listLoggedDates(db),
    listTransactions(db, { from: today, to: today }),
    listBillOccurrences(db, cycle.start, cycle.end),
  ]);
  const spentBeforeToday =
    yesterday >= cycle.start
      ? await getDiscretionarySpend(db, cycle.start, yesterday)
      : { needs: 0, wants: 0 };
  const reserved = bills.reduce((sum, b) => sum + b.bill.amount, 0);
  // Unpaid bills that are overdue or due within a few days.
  const soon = new Date(now.getFullYear(), now.getMonth(), now.getDate() + DUE_SOON_DAYS);
  const billsDue = bills.filter((b) => !b.paid && b.dueDate <= toISODate(soon));

  const planned = plan
    ? splitAmounts(plan.income, { needs: plan.needs_pct, wants: plan.wants_pct, savings: plan.savings_pct })
    : null;
  const { budget, left } = todayBudget({
    plan: planned,
    spentBeforeToday,
    spentToday,
    daysLeft: daysLeft(cycle, today),
    customDaily,
    reserved,
  });

  return {
    cycle,
    hasPlan: plan != null,
    isCustomBudget: customDaily != null,
    budget,
    left,
    spentToday,
    checkin,
    streak: computeStreak(loggedDates, today),
    todayTx,
    billsDue,
    allBills: bills,
    reserved,
  };
}

export type TodayData = Awaited<ReturnType<typeof loadToday>>;

export function useToday() {
  const today = toISODate(new Date());
  return { today, ...useQuery(`today:${today}`, (db) => loadToday(db, today)) };
}
