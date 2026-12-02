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

/** Every due occurrence of every active bill within [from, to], with paid status. */
export async function listBillOccurrences(db: SQLiteDatabase, from: string, to: string) {
  const [bills, payments] = await Promise.all([
    listBills(db),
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
  return out.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

/** Records the bill's expense transaction and marks that occurrence paid. */
export async function markBillPaid(db: SQLiteDatabase, bill: Bill, dueDate: string, paidOn: string) {
  await db.withExclusiveTransactionAsync(async (tx) => {
    const r = await tx.runAsync(
      `INSERT INTO transactions (type, category_id, amount, note, date) VALUES ('expense', ?, ?, ?, ?)`,
      bill.category_id,
      bill.amount,
      bill.name,
      paidOn
    );
    await tx.runAsync(
      `INSERT INTO bill_payments (bill_id, due_date, transaction_id) VALUES (?, ?, ?)
       ON CONFLICT(bill_id, due_date) DO UPDATE SET transaction_id = excluded.transaction_id`,
      bill.id,
      dueDate,
      r.lastInsertRowId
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
