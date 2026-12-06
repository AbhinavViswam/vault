import type { SQLiteDatabase } from 'expo-sqlite';

import type { Category, Totals, TransactionInput, TransactionWithCategory, TxType } from './types';

const TX_SELECT = `
  SELECT t.*, c.name AS category_name, p.name AS pot_name
  FROM transactions t
  JOIN categories c ON c.id = t.category_id
  LEFT JOIN pots p ON p.id = t.pot_id
`;

export type DateRange = { from?: string; to?: string };

function rangeWhere(range: DateRange, column: string) {
  const where: string[] = [];
  const params: string[] = [];
  if (range.from) {
    where.push(`${column} >= ?`);
    params.push(range.from);
  }
  if (range.to) {
    where.push(`${column} <= ?`);
    params.push(range.to);
  }
  return { where, params };
}

export function listCategories(db: SQLiteDatabase, type?: TxType) {
  return type
    ? db.getAllAsync<Category>(
        'SELECT * FROM categories WHERE archived = 0 AND type = ? ORDER BY id',
        type
      )
    : db.getAllAsync<Category>('SELECT * FROM categories WHERE archived = 0 ORDER BY type, id');
}

export function listTransactions(
  db: SQLiteDatabase,
  opts: DateRange & { type?: TxType; limit?: number } = {}
) {
  const { where, params } = rangeWhere(opts, 't.date');
  const allParams: (string | number)[] = [...params];
  if (opts.type) {
    where.push('t.type = ?');
    allParams.push(opts.type);
  }
  let sql = TX_SELECT;
  if (where.length) sql += ` WHERE ${where.join(' AND ')}`;
  sql += ' ORDER BY t.date DESC, t.id DESC';
  if (opts.limit) {
    sql += ' LIMIT ?';
    allParams.push(opts.limit);
  }
  return db.getAllAsync<TransactionWithCategory>(sql, allParams);
}

export function getTransaction(db: SQLiteDatabase, id: number) {
  return db.getFirstAsync<TransactionWithCategory>(`${TX_SELECT} WHERE t.id = ?`, id);
}

export async function createTransaction(db: SQLiteDatabase, input: TransactionInput) {
  const res = await db.runAsync(
    'INSERT INTO transactions (type, category_id, amount, note, date, goal_id, pot_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
    input.type,
    input.category_id,
    input.amount,
    input.note,
    input.date,
    input.type === 'saving' ? (input.goal_id ?? null) : null,
    // Savings: the account it's kept in. Spends: the account it was paid from (null = spending money).
    input.type === 'saving' || input.type === 'expense' ? (input.pot_id ?? null) : null
  );
  return res.lastInsertRowId;
}

export async function updateTransaction(db: SQLiteDatabase, id: number, input: TransactionInput) {
  await assertNotLinked(db, id);
  await db.runAsync(
    `UPDATE transactions
     SET type = ?, category_id = ?, amount = ?, note = ?, date = ?, goal_id = ?,
         pot_id = CASE
           WHEN ? NOT IN ('saving', 'expense') THEN NULL
           -- Type changed (saving ↔ spend): the old account link meant the opposite, so drop it
           -- unless a new account was chosen explicitly.
           WHEN type <> ? THEN ?
           ELSE COALESCE(?, CASE WHEN ? THEN NULL ELSE pot_id END)
         END,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?`,
    input.type,
    input.category_id,
    input.amount,
    input.note,
    input.date,
    input.type === 'saving' ? (input.goal_id ?? null) : null,
    input.type,
    input.type,
    input.pot_id ?? null,
    input.pot_id ?? null,
    // pot_id: null clears it; undefined keeps what's there.
    input.pot_id === null ? 1 : 0,
    id
  );
}

/**
 * The investment a savings entry was created for (its funding, or a top-up), if any. Such entries
 * are managed from the investment — editing/deleting them alone would break Total money.
 */
export function linkedInvestment(db: SQLiteDatabase, txId: number) {
  return db.getFirstAsync<{ id: number; name: string; kind: string }>(
    `SELECT id, name, kind FROM investments WHERE saving_tx_id = ?
     UNION ALL
     SELECT i.id, i.name, i.kind FROM investment_topups t JOIN investments i ON i.id = t.investment_id
     WHERE t.transaction_id = ?
     LIMIT 1`,
    txId,
    txId
  );
}

async function assertNotLinked(db: SQLiteDatabase, id: number) {
  const inv = await linkedInvestment(db, id);
  if (inv) throw new Error(`This entry belongs to ${inv.name}. Change or remove it from the investment.`);
}

export async function deleteTransaction(db: SQLiteDatabase, id: number) {
  await assertNotLinked(db, id);
  // A deleted bill payment makes the bill unpaid again.
  await db.runAsync('DELETE FROM bill_payments WHERE transaction_id = ?', id);
  await db.runAsync('DELETE FROM transactions WHERE id = ?', id);
}

/** Sum of amounts per type, optionally within an inclusive date range. */
export async function getTotals(db: SQLiteDatabase, range: DateRange = {}): Promise<Totals> {
  const { where, params } = rangeWhere(range, 'date');
  const rows = await db.getAllAsync<{ type: TxType; total: number | null }>(
    `SELECT type, SUM(amount) AS total FROM transactions
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     GROUP BY type`,
    params
  );
  const totals: Totals = { income: 0, expense: 0, saving: 0 };
  for (const r of rows) totals[r.type] = r.total ?? 0;
  return totals;
}

/** Per-category totals for one type within a range, largest first. */
export function getCategoryBreakdown(db: SQLiteDatabase, type: TxType, range: DateRange = {}) {
  const { where, params } = rangeWhere(range, 't.date');
  return db.getAllAsync<{ category_id: number; name: string; total: number }>(
    `SELECT c.id AS category_id, c.name, SUM(t.amount) AS total
     FROM transactions t JOIN categories c ON c.id = t.category_id
     WHERE t.type = ? ${where.length ? `AND ${where.join(' AND ')}` : ''}
     GROUP BY c.id ORDER BY total DESC`,
    [type, ...params]
  );
}

export async function getSetting(db: SQLiteDatabase, key: string) {
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM settings WHERE key = ?',
    key
  );
  return row?.value ?? null;
}

export async function setSetting(db: SQLiteDatabase, key: string, value: string) {
  await db.runAsync(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    value
  );
}
