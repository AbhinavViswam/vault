import type { SQLiteDatabase } from 'expo-sqlite';

import type { Cycle, Split } from '@/domain/budget';
import { cycleFor, DEFAULT_SPLIT, splitAmounts } from '@/domain/budget';
import {
  formatSplit,
  isEarned,
  parseSplit,
  PAY_FREQUENCIES,
  type PayFrequency,
  type PaySchedule,
} from '@/domain/pay';
import { fromISODate } from '@/lib/dates';

import { getSetting, setSetting } from './repo';
import type { Bucket, BudgetPlan } from './types';

export const DEFAULT_PAYDAY_DAY = 1;

export async function getPaydayDay(db: SQLiteDatabase) {
  const v = Number(await getSetting(db, 'paydayDay'));
  return Number.isInteger(v) && v >= 1 && v <= 31 ? v : DEFAULT_PAYDAY_DAY;
}

/**
 * Changes the payday. Saved salary plans move with it — each to the new pay month that overlaps it
 * most (the one containing its middle day) — so this month's budget doesn't vanish (owner, 2026-12-05).
 */
export async function setPaydayDay(db: SQLiteDatabase, day: number) {
  const old = await getPaydayDay(db);
  await db.withExclusiveTransactionAsync(async (tx) => {
    if (old !== day) {
      const plans = await tx.getAllAsync<{ id: number; cycle_start: string; cycle_end: string }>(
        'SELECT id, cycle_start, cycle_end FROM budget_plans ORDER BY cycle_start DESC'
      );
      for (const p of plans) {
        const a = fromISODate(p.cycle_start).getTime();
        const b = fromISODate(p.cycle_end).getTime();
        const target = cycleFor(new Date(a + (b - a) / 2), day);
        if (target.start === p.cycle_start) continue;
        await tx.runAsync(
          `UPDATE budget_plans SET cycle_start = ?, cycle_end = ?
           WHERE id = ? AND NOT EXISTS (SELECT 1 FROM budget_plans WHERE cycle_start = ?)`,
          target.start,
          target.end,
          p.id,
          target.start
        );
      }
    }
    await setSetting(tx, 'paydayDay', String(day));
  });
}

// ── How you get paid ────────────────────────────────────────────────

export async function getPaySchedule(db: SQLiteDatabase): Promise<PaySchedule> {
  const [frequency, weekday, paydayDay] = await Promise.all([
    getSetting(db, 'payFrequency'),
    getSetting(db, 'payWeekday'),
    getPaydayDay(db),
  ]);
  const w = Number(weekday);
  return {
    frequency: PAY_FREQUENCIES.includes(frequency as PayFrequency) ? (frequency as PayFrequency) : 'monthly',
    paydayDay,
    weekday: weekday !== null && Number.isInteger(w) && w >= 0 && w <= 6 ? w : 5,
  };
}

export function setPayFrequency(db: SQLiteDatabase, f: PayFrequency) {
  return setSetting(db, 'payFrequency', f);
}

export function setPayWeekday(db: SQLiteDatabase, weekday: number) {
  return setSetting(db, 'payWeekday', String(weekday));
}

/** Needs/Wants/Savings % for daily/weekly/irregular pay (defaults to the last salary plan's split). */
export async function getPaySplit(db: SQLiteDatabase): Promise<Split> {
  const saved = parseSplit(await getSetting(db, 'paySplit'));
  if (saved) return saved;
  const latest = await getLatestPlan(db);
  return latest ? { needs: latest.needs_pct, wants: latest.wants_pct, savings: latest.savings_pct } : DEFAULT_SPLIT;
}

export function setPaySplit(db: SQLiteDatabase, split: Split) {
  return setSetting(db, 'paySplit', formatSplit(split));
}

/** Income logged in a period — excluding investment interest payouts, which aren't spending money. */
export async function getEarnedIncome(db: SQLiteDatabase, period: Cycle) {
  const row = await db.getFirstAsync<{ total: number | null }>(
    `SELECT SUM(amount) AS total FROM transactions
     WHERE type = 'income' AND date BETWEEN ? AND ?
       AND id NOT IN (SELECT payout_tx_id FROM investments WHERE payout_tx_id IS NOT NULL)`,
    period.start,
    period.end
  );
  return row?.total ?? 0;
}

export type PeriodPlan = { income: number; needs_pct: number; wants_pct: number; savings_pct: number };

/**
 * The plan behind a period's budget. Monthly salary: the saved payday plan.
 * Daily/weekly/irregular: what was actually earned in the period, split by the chosen %.
 */
export async function getPeriodPlan(db: SQLiteDatabase, period: Cycle, schedule: PaySchedule): Promise<PeriodPlan | null> {
  if (!isEarned(schedule.frequency)) return getPlanForCycle(db, period.start);
  const [income, split] = await Promise.all([getEarnedIncome(db, period), getPaySplit(db)]);
  return income > 0 ? { income, needs_pct: split.needs, wants_pct: split.wants, savings_pct: split.savings } : null;
}

export function getPlanForCycle(db: SQLiteDatabase, cycleStart: string) {
  return db.getFirstAsync<BudgetPlan>('SELECT * FROM budget_plans WHERE cycle_start = ?', cycleStart);
}

/** The most recent plan — its split is the default for the next payday. */
export function getLatestPlan(db: SQLiteDatabase) {
  return db.getFirstAsync<BudgetPlan>('SELECT * FROM budget_plans ORDER BY cycle_start DESC LIMIT 1');
}

/** Actual money per bucket in a date range: spend split by category bucket, plus savings. */
export async function getBucketTotals(db: SQLiteDatabase, cycle: Cycle) {
  const rows = await db.getAllAsync<{ bucket: Bucket | null; total: number }>(
    `SELECT c.bucket AS bucket, SUM(t.amount) AS total
     FROM transactions t JOIN categories c ON c.id = t.category_id
     WHERE t.type IN ('expense', 'saving') AND t.date BETWEEN ? AND ?
     GROUP BY c.bucket`,
    cycle.start,
    cycle.end
  );
  const totals = { needs: 0, wants: 0, savings: 0 };
  for (const r of rows) totals[r.bucket ?? 'wants'] += r.total ?? 0;
  return totals;
}

export async function setCategoryBucket(db: SQLiteDatabase, categoryId: number, bucket: Bucket) {
  await db.runAsync('UPDATE categories SET bucket = ? WHERE id = ?', bucket, categoryId);
}

export type PaydayInput = {
  cycle: Cycle;
  income: number;
  split: Split;
  /** Income category for the salary transaction. */
  salaryCategoryId: number;
  /** Savings category to move the savings portion into, or null to not record it now. */
  savingsCategoryId: number | null;
  /** Optional goal the payday savings go towards. */
  goalId?: number | null;
  /** Day the salary arrived (`YYYY-MM-DD`). */
  receivedOn: string;
};

/**
 * Payday Mode "Apply": records the salary, the cycle's plan and (optionally) the savings
 * transfer, atomically. Re-applying for the same cycle updates everything in place.
 */
export async function savePaydayPlan(db: SQLiteDatabase, input: PaydayInput) {
  const { cycle, income, split } = input;
  const amounts = splitAmounts(income, split);
  // A salary that arrives early still belongs to the cycle it pays for.
  const txDate = input.receivedOn < cycle.start ? cycle.start : input.receivedOn;

  await db.withExclusiveTransactionAsync(async (tx) => {
    const existing = await tx.getFirstAsync<BudgetPlan>(
      'SELECT * FROM budget_plans WHERE cycle_start = ?',
      cycle.start
    );

    const txExists = async (id: number | null | undefined) =>
      id != null && (await tx.getFirstAsync('SELECT 1 FROM transactions WHERE id = ?', id)) != null;

    // Salary transaction
    let incomeTxId = existing?.income_tx_id ?? null;
    if (await txExists(incomeTxId)) {
      await tx.runAsync(
        `UPDATE transactions SET amount = ?, category_id = ?, date = ?,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`,
        income,
        input.salaryCategoryId,
        txDate,
        incomeTxId
      );
    } else {
      const r = await tx.runAsync(
        `INSERT INTO transactions (type, category_id, amount, note, date) VALUES ('income', ?, ?, 'Salary', ?)`,
        input.salaryCategoryId,
        income,
        txDate
      );
      incomeTxId = r.lastInsertRowId;
    }

    // Savings moved aside
    let savingsTxId = existing?.savings_tx_id ?? null;
    const wantSavingsTx = input.savingsCategoryId != null && amounts.savings > 0;
    if (wantSavingsTx && (await txExists(savingsTxId))) {
      await tx.runAsync(
        `UPDATE transactions SET amount = ?, category_id = ?, date = ?, goal_id = ?,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`,
        amounts.savings,
        input.savingsCategoryId,
        txDate,
        input.goalId ?? null,
        savingsTxId
      );
    } else if (wantSavingsTx) {
      const r = await tx.runAsync(
        `INSERT INTO transactions (type, category_id, amount, note, date, goal_id)
         VALUES ('saving', ?, ?, 'Payday savings', ?, ?)`,
        input.savingsCategoryId,
        amounts.savings,
        txDate,
        input.goalId ?? null
      );
      savingsTxId = r.lastInsertRowId;
    } else {
      if (await txExists(savingsTxId)) await tx.runAsync('DELETE FROM transactions WHERE id = ?', savingsTxId);
      savingsTxId = null;
    }

    if (existing) {
      await tx.runAsync(
        `UPDATE budget_plans SET income = ?, needs_pct = ?, wants_pct = ?, savings_pct = ?,
           income_tx_id = ?, savings_tx_id = ?, cycle_end = ?,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?`,
        income,
        split.needs,
        split.wants,
        split.savings,
        incomeTxId,
        savingsTxId,
        cycle.end,
        existing.id
      );
    } else {
      await tx.runAsync(
        `INSERT INTO budget_plans
           (cycle_start, cycle_end, income, needs_pct, wants_pct, savings_pct, income_tx_id, savings_tx_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        cycle.start,
        cycle.end,
        income,
        split.needs,
        split.wants,
        split.savings,
        incomeTxId,
        savingsTxId
      );
    }
  });
}

export async function deletePlan(db: SQLiteDatabase, planId: number) {
  await db.runAsync('DELETE FROM budget_plans WHERE id = ?', planId);
}

/** Spent and saved in each period (for the Plan tab's month list). Same order as `periods`. */
export async function getPeriodTotals(db: SQLiteDatabase, periods: Cycle[]) {
  if (periods.length === 0) return [];
  const oldest = periods[periods.length - 1].start;
  const rows = await db.getAllAsync<{ date: string; type: 'expense' | 'saving'; total: number }>(
    `SELECT date, type, SUM(amount) AS total FROM transactions
     WHERE type IN ('expense', 'saving') AND date >= ?
     GROUP BY date, type`,
    oldest
  );
  return periods.map((p) => {
    let spent = 0;
    let saved = 0;
    for (const r of rows) {
      if (r.date < p.start || r.date > p.end) continue;
      if (r.type === 'expense') spent += r.total;
      else saved += r.total;
    }
    return { period: p, spent, saved };
  });
}
