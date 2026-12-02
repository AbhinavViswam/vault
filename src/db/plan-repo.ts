import type { SQLiteDatabase } from 'expo-sqlite';

import type { Cycle, Split } from '@/domain/budget';
import { splitAmounts } from '@/domain/budget';

import { getSetting, setSetting } from './repo';
import type { Bucket, BudgetPlan } from './types';

export const DEFAULT_PAYDAY_DAY = 1;

export async function getPaydayDay(db: SQLiteDatabase) {
  const v = Number(await getSetting(db, 'paydayDay'));
  return Number.isInteger(v) && v >= 1 && v <= 31 ? v : DEFAULT_PAYDAY_DAY;
}

export function setPaydayDay(db: SQLiteDatabase, day: number) {
  return setSetting(db, 'paydayDay', String(day));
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
