import type { SQLiteDatabase } from 'expo-sqlite';

import { listBillOccurrences } from '@/db/bills-repo';
import {
  getCheckin,
  getCustomDailyBudget,
  getDiscretionarySpend,
  getSpendOn,
  listLoggedDates,
} from '@/db/daily-repo';
import { getPaySchedule, getPeriodPlan } from '@/db/plan-repo';
import { listTransactions } from '@/db/repo';
import { useQuery } from '@/db/store';
import { dailyAllowance, splitAmounts, todayBudget } from '@/domain/budget';
import { budgetDays, nextPayday, periodFor } from '@/domain/pay';
import { DUE_SOON_DAYS } from '@/domain/planning';
import { computeStreak } from '@/domain/streak';
import { toISODate } from '@/lib/dates';

export async function loadToday(db: SQLiteDatabase, today: string) {
  const now = new Date();
  const yesterday = toISODate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const schedule = await getPaySchedule(db);
  const cycle = periodFor(now, schedule);

  const [plan, customDaily, spentToday, checkin, loggedDates, todayTx, bills] = await Promise.all([
    getPeriodPlan(db, cycle, schedule),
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
  const days = budgetDays(schedule, cycle, today);
  const { budget, left } = todayBudget({
    plan: planned,
    spentBeforeToday,
    spentToday,
    daysLeft: days,
    customDaily,
    reserved,
  });
  // Tomorrow's budget if nothing more is spent today — worked out exactly like Today's screen will.
  const tomorrow =
    customDaily ??
    (planned && days > 1
      ? dailyAllowance({
          plan: planned,
          spentNeeds: spentBeforeToday.needs + spentToday,
          spentWants: spentBeforeToday.wants,
          daysLeft: days - 1,
          reserved,
        })
      : null);

  return {
    cycle,
    schedule,
    /** Next expected payday, or null for daily/irregular pay. */
    nextPayday: nextPayday(schedule, cycle),
    hasPlan: plan != null,
    isCustomBudget: customDaily != null,
    budget,
    left,
    tomorrow,
    spentToday,
    checkin,
    streak: computeStreak(loggedDates, today),
    /** Days with anything logged — the streak badge waits for 3. */
    daysLogged: loggedDates.length,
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
