import type { SQLiteDatabase } from 'expo-sqlite';

import { billDueDates } from '@/domain/planning';

import type { Bill, BillPayment } from './types';

export type BillWithCategory = Bill & { category_name: string };

export type BillOccurrence = {
  bill: BillWithCategory;
  dueDate: string;
  paid: boolean;
  transactionId: number | null;
};

export type BillInput = { name: string; amount: number; category_id: number; due_day: number };

export function listBills(db: SQLiteDatabase) {
  return db.getAllAsync<BillWithCategory>(
    `SELECT b.*, c.name AS category_name FROM bills b JOIN categories c ON c.id = b.category_id
     WHERE b.active = 1 ORDER BY b.due_day, b.name`
  );
}

export function getBill(db: SQLiteDatabase, id: number) {
  return db.getFirstAsync<BillWithCategory>(
    `SELECT b.*, c.name AS category_name FROM bills b JOIN categories c ON c.id = b.category_id WHERE b.id = ?`,
    id
  );
}

export async function saveBill(db: SQLiteDatabase, input: BillInput, id?: number) {
  if (id) {
    await db.runAsync(
      'UPDATE bills SET name = ?, amount = ?, category_id = ?, due_day = ? WHERE id = ?',
      input.name,
      input.amount,
      input.category_id,
      input.due_day,
      id
    );
    return id;
  }
  const r = await db.runAsync(
    'INSERT INTO bills (name, amount, category_id, due_day) VALUES (?, ?, ?, ?)',
    input.name,
    input.amount,
    input.category_id,
    input.due_day
  );
  return r.lastInsertRowId;
}

/** Stops tracking a bill. Past payments (and their transactions) are kept. */
export async function removeBill(db: SQLiteDatabase, id: number) {
  await db.runAsync('UPDATE bills SET active = 0 WHERE id = ?', id);
}

/**
 * Every due occurrence of every active bill within [from, to], with paid status — plus occurrences
 * already PAID for bills you've since stopped tracking (that money was still spent this month, and
 * bill payments are kept out of day-to-day spending, so dropping them would inflate the budget).
 */
export async function listBillOccurrences(db: SQLiteDatabase, from: string, to: string) {
  const [bills, stopped, payments] = await Promise.all([
    listBills(db),
    db.getAllAsync<BillWithCategory>(
      `SELECT b.*, c.name AS category_name FROM bills b JOIN categories c ON c.id = b.category_id
       WHERE b.active = 0 AND b.id IN (SELECT bill_id FROM bill_payments WHERE due_date BETWEEN ? AND ?)`,
      from,
      to
    ),
    db.getAllAsync<BillPayment>('SELECT * FROM bill_payments WHERE due_date BETWEEN ? AND ?', from, to),
  ]);
  const paid = new Map(payments.map((p) => [`${p.bill_id}:${p.due_date}`, p]));
  const out: BillOccurrence[] = [];
  for (const bill of bills) {
    for (const dueDate of billDueDates(bill.due_day, from, to)) {
      const p = paid.get(`${bill.id}:${dueDate}`);
      out.push({ bill, dueDate, paid: !!p, transactionId: p?.transaction_id ?? null });
    }
  }
  for (const bill of stopped) {
    for (const p of payments) {
      if (p.bill_id === bill.id) out.push({ bill, dueDate: p.due_date, paid: true, transactionId: p.transaction_id });
    }
  }
  return out.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

/** Records the bill's expense transaction and marks that occurrence paid. */
export async function markBillPaid(db: SQLiteDatabase, bill: Bill, dueDate: string, paidOn: string) {
  await db.withExclusiveTransactionAsync(async (tx) => {
    // Claim this bill + due date first, in one atomic step. If it's already marked paid (double tap,
    // two screens out of sync) the claim does nothing and we stop — never a 2nd expense.
    const claim = await tx.runAsync(
      'INSERT INTO bill_payments (bill_id, due_date) VALUES (?, ?) ON CONFLICT(bill_id, due_date) DO NOTHING',
      bill.id,
      dueDate
    );
    if (claim.changes === 0) return;
    const r = await tx.runAsync(
      `INSERT INTO transactions (type, category_id, amount, note, date) VALUES ('expense', ?, ?, ?, ?)`,
      bill.category_id,
      bill.amount,
      bill.name,
      paidOn
    );
    await tx.runAsync(
      'UPDATE bill_payments SET transaction_id = ? WHERE bill_id = ? AND due_date = ?',
      r.lastInsertRowId,
      bill.id,
      dueDate
    );
  });
}

/** Undo "mark paid": removes the payment and the expense it created. */
export async function unmarkBillPaid(db: SQLiteDatabase, billId: number, dueDate: string) {
  await db.withExclusiveTransactionAsync(async (tx) => {
    const p = await tx.getFirstAsync<BillPayment>(
      'SELECT * FROM bill_payments WHERE bill_id = ? AND due_date = ?',
      billId,
      dueDate
    );
    if (p?.transaction_id != null) await tx.runAsync('DELETE FROM transactions WHERE id = ?', p.transaction_id);
    await tx.runAsync('DELETE FROM bill_payments WHERE bill_id = ? AND due_date = ?', billId, dueDate);
  });
}
