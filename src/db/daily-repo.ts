import type { SQLiteDatabase } from 'expo-sqlite';

import { getSetting, setSetting } from './repo';
import type { Category, Checkin } from './types';

/** Bill payments are budgeted separately, so daily spending leaves them out. */
const NOT_A_BILL = 'id NOT IN (SELECT transaction_id FROM bill_payments WHERE transaction_id IS NOT NULL)';

/** Day-to-day spending on one day (excludes bill payments). */
export async function getSpendOn(db: SQLiteDatabase, date: string) {
  const row = await db.getFirstAsync<{ total: number | null }>(
    `SELECT SUM(amount) AS total FROM transactions WHERE type = 'expense' AND date = ? AND ${NOT_A_BILL}`,
    date
  );
  return row?.total ?? 0;
}

/** Day-to-day Needs/Wants spending in a range (excludes bill payments). */
export async function getDiscretionarySpend(db: SQLiteDatabase, from: string, to: string) {
  const rows = await db.getAllAsync<{ bucket: string | null; total: number }>(
    `SELECT c.bucket AS bucket, SUM(t.amount) AS total
     FROM transactions t JOIN categories c ON c.id = t.category_id
     WHERE t.type = 'expense' AND t.date BETWEEN ? AND ?
       AND t.${NOT_A_BILL}
     GROUP BY c.bucket`,
    from,
    to
  );
  const totals = { needs: 0, wants: 0 };
  for (const r of rows) totals[r.bucket === 'needs' ? 'needs' : 'wants'] += r.total ?? 0;
  return totals;
}

export function getCheckin(db: SQLiteDatabase, date: string) {
  return db.getFirstAsync<Checkin>('SELECT * FROM checkins WHERE date = ?', date);
}

export async function saveCheckin(db: SQLiteDatabase, date: string, onBudget: boolean, note = '') {
  await db.runAsync(
    `INSERT INTO checkins (date, on_budget, note) VALUES (?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET on_budget = excluded.on_budget, note = excluded.note`,
    date,
    onBudget ? 1 : 0,
    note
  );
}

/** Every day with a transaction or a check-in, newest first (for the streak). */
export async function listLoggedDates(db: SQLiteDatabase) {
  const rows = await db.getAllAsync<{ date: string }>(
    'SELECT date FROM transactions UNION SELECT date FROM checkins ORDER BY date DESC'
  );
  return rows.map((r) => r.date);
}

export function listCheckins(db: SQLiteDatabase, from: string, to: string) {
  return db.getAllAsync<Checkin>('SELECT * FROM checkins WHERE date BETWEEN ? AND ?', from, to);
}

/** Expense categories ordered by how often they're used (most used first). */
export function listExpenseCategoriesByUse(db: SQLiteDatabase) {
  return db.getAllAsync<Category>(
    `SELECT c.* FROM categories c
     LEFT JOIN transactions t ON t.category_id = c.id
     WHERE c.type = 'expense' AND c.archived = 0
     GROUP BY c.id
     ORDER BY COUNT(t.id) DESC, c.id`
  );
}

/** Latest category used for each distinct note — lets quick-log learn "tea" → Food. */
export function listNoteHistory(db: SQLiteDatabase) {
  return db.getAllAsync<{ note: string; categoryName: string }>(
    `SELECT t.note AS note, c.name AS categoryName
     FROM transactions t JOIN categories c ON c.id = t.category_id
     WHERE t.type = 'expense' AND t.note != ''
       AND t.id = (SELECT MAX(t2.id) FROM transactions t2 WHERE t2.type = 'expense' AND lower(t2.note) = lower(t.note))
     ORDER BY t.id DESC LIMIT 300`
  );
}

/** Custom daily budget in minor units, or null for automatic (from the payday plan). */
export async function getCustomDailyBudget(db: SQLiteDatabase) {
  const v = Number(await getSetting(db, 'dailyBudget'));
  return Number.isInteger(v) && v > 0 ? v : null;
}

export function setCustomDailyBudget(db: SQLiteDatabase, minor: number | null) {
  return setSetting(db, 'dailyBudget', minor ? String(minor) : '0');
}

/** Day-to-day spending per day in a range (excludes bill payments). Days with no spend are omitted. */
export function listDailySpend(db: SQLiteDatabase, from: string, to: string) {
  return db.getAllAsync<{ date: string; total: number }>(
    `SELECT date, SUM(amount) AS total FROM transactions
     WHERE type = 'expense' AND date BETWEEN ? AND ? AND ${NOT_A_BILL}
     GROUP BY date ORDER BY date`,
    from,
    to
  );
}

/** Savings put aside per month (`YYYY-MM`), oldest first. */
export function listMonthlySavings(db: SQLiteDatabase) {
  return db.getAllAsync<{ month: string; total: number }>(
    `SELECT substr(date, 1, 7) AS month, SUM(amount) AS total FROM transactions
     WHERE type = 'saving' GROUP BY month ORDER BY month`
  );
}
