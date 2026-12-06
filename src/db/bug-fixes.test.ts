import { describe, expect, it, jest } from '@jest/globals';
import type { SQLiteDatabase } from 'expo-sqlite';

import { loadSnapshot } from '@/coach/snapshot';
import { getBill, listBillOccurrences, markBillPaid, removeBill, saveBill, unmarkBillPaid } from '@/db/bills-repo';
import { addTopUp, getInvestment, removeInvestment, removeTopUp, saveInvestment , closeInvestment } from '@/db/investments-repo';
import { getNetWorth, reapplySetupBalance, setSetupBalance } from '@/db/net-worth-repo';
import { getPeriodPlan, getPaySchedule, getPlanForCycle, savePaydayPlan, setPaydayDay, setPayFrequency, setPaySplit } from '@/db/plan-repo';

import { loadToday } from '@/hooks/use-today';
import { listActivity } from '@/db/activity-repo';
import { periodFor } from '@/domain/pay';
import { accountTooLow, addPotMove, closePot, getPot, listPots, potHistory, savePot, unassignedSavings } from '@/db/pots-repo';
import { createTransaction, deleteTransaction, listCategories, updateTransaction } from '@/db/repo';
import { migrateDbIfNeeded, SCHEMA_VERSION } from '@/db/schema';
import { createBackup, restoreBackup } from '@/backup/backup';
import { cycleFor, shiftCycle } from '@/domain/budget';
import { mySavings } from '@/domain/insights';
import { toISODate } from '@/lib/dates';

jest.mock('expo-sqlite', () => ({
  useSQLiteContext: jest.fn(),
}));

type SqliteModule = {
  DatabaseSync: new (path: string) => {
    exec: (sql: string) => void;
    prepare: (sql: string) => {
      run: (...params: unknown[]) => { lastInsertRowid: number | bigint; changes: number | bigint };
      get: (...params: unknown[]) => unknown;
      all: (...params: unknown[]) => unknown[];
    };
    close: () => void;
  };
};

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require('node:sqlite') as SqliteModule;

function flattenParams(params: unknown[]) {
  return params.length === 1 && Array.isArray(params[0]) ? params[0] : params;
}

/** Minimal `expo-sqlite` adapter backed by Node's built-in in-memory SQLite. */
async function createTestDb() {
  const raw = new DatabaseSync(':memory:');
  let txDepth = 0;

  const db = {
    async execAsync(sql: string) {
      raw.exec(sql);
    },
    async runAsync(sql: string, ...params: unknown[]) {
      const res = raw.prepare(sql).run(...flattenParams(params));
      return {
        lastInsertRowId: Number(res.lastInsertRowid),
        changes: Number(res.changes),
      };
    },
    async getFirstAsync<T>(sql: string, ...params: unknown[]): Promise<T | null> {
      return (raw.prepare(sql).get(...flattenParams(params)) as T | undefined) ?? null;
    },
    async getAllAsync<T>(sql: string, ...params: unknown[]): Promise<T[]> {
      return raw.prepare(sql).all(...flattenParams(params)) as T[];
    },
    async withTransactionAsync(task: () => Promise<void>) {
      const top = txDepth === 0;
      txDepth += 1;
      if (top) raw.exec('BEGIN');
      try {
        await task();
        if (top) raw.exec('COMMIT');
      } catch (e) {
        if (top) raw.exec('ROLLBACK');
        throw e;
      } finally {
        txDepth -= 1;
      }
    },
    async withExclusiveTransactionAsync(task: (tx: SQLiteDatabase) => Promise<void>) {
      const top = txDepth === 0;
      txDepth += 1;
      if (top) raw.exec('BEGIN IMMEDIATE');
      try {
        await task(db);
        if (top) raw.exec('COMMIT');
      } catch (e) {
        if (top) raw.exec('ROLLBACK');
        throw e;
      } finally {
        txDepth -= 1;
      }
    },
    close() {
      raw.close();
    },
  } as unknown as SQLiteDatabase & { close: () => void };

  await migrateDbIfNeeded(db);
  return db;
}

const K = 100_000; // ₹1,000 in paise
const fromISO = (iso: string) => new Date(`${iso}T00:00:00`).getTime();

describe('bug fixes integration (SQLite)', () => {
  it('1. same-day pot correction + deposit keeps the deposit and sorts history newest-first', async () => {
    const db = await createTestDb();
    try {
      const today = toISODate(new Date());
      const potId = await savePot(db, { name: 'SBI Savings', emoji: '🏦', rate_bp: 0, compounding: 'quarterly' });
      const savingCats = await listCategories(db, 'saving');

      // Earlier deposit today gets overridden by a later correction, while a deposit after the correction stays.
      const firstDepositId = await createTransaction(db, {
        type: 'saving',
        category_id: savingCats[0].id,
        amount: 5 * K,
        note: 'Morning deposit',
        date: today,
        pot_id: potId,
      });
      await db.runAsync("UPDATE transactions SET created_at = '2026-01-01T08:00:00.000Z' WHERE id = ?", firstDepositId);

      const moveId = await addPotMove(db, { kind: 'set', pot_id: potId, amount: 12 * K, date: today, note: 'Real balance' });
      await db.runAsync("UPDATE pot_moves SET created_at = '2026-01-01T10:00:00.000Z' WHERE id = ?", moveId);

      const laterDepositId = await createTransaction(db, {
        type: 'saving',
        category_id: savingCats[0].id,
        amount: 2 * K,
        note: 'Evening deposit',
        date: today,
        pot_id: potId,
      });
      await db.runAsync("UPDATE transactions SET created_at = '2026-01-01T18:00:00.000Z' WHERE id = ?", laterDepositId);

      const pot = await getPot(db, potId);
      expect(pot?.summary.balance).toBe(14 * K);

      const history = await potHistory(db, potId);
      expect(history.map((h) => [h.kind, h.amount])).toEqual([
        ['deposit', 2 * K],
        ['set', 12 * K],
        ['deposit', 5 * K],
      ]);
    } finally {
      db.close();
    }
  });

  it('2. editing a pot-funded FD updates the linked pot withdrawal and saving transaction', async () => {
    const db = await createTestDb();
    try {
      const today = toISODate(new Date());
      const potId = await savePot(db, { name: 'SBI Savings', emoji: '🏦', rate_bp: 0, compounding: 'quarterly' });
      await addPotMove(db, { kind: 'set', pot_id: potId, amount: 20 * K, date: today });

      const fdId = await saveInvestment(
        db,
        {
          name: 'SBI FD',
          kind: 'fd',
          amount: 10 * K,
          rate_bp: 700,
          compounding: 'quarterly',
          start_date: today,
          maturity_date: '2027-12-02',
        },
        { funding: potId }
      );

      // Edit the FD amount from ₹10k to ₹13k.
      await saveInvestment(
        db,
        {
          name: 'SBI FD',
          kind: 'fd',
          amount: 13 * K,
          rate_bp: 700,
          compounding: 'quarterly',
          start_date: today,
          maturity_date: '2027-12-02',
        },
        { id: fdId }
      );

      const pot = await getPot(db, potId);
      expect(pot?.summary.balance).toBe(7 * K);

      const worth = await getNetWorth(db);
      expect(worth.inHand).toBe(0);
      expect(worth.savings).toBe(7 * K);
      expect(worth.investments).toBe(13 * K);
      expect(worth.total).toBe(20 * K);
    } finally {
      db.close();
    }
  });

  it('3a. skipping setup salary and planning later does not double-count salary and preserves intermediate expenses', async () => {
    const db = await createTestDb();
    try {
      const now = new Date();
      const today = toISODate(now);
      const cycle = cycleFor(now, 1);

      // User enters ₹40k bank balance (already includes ₹30k salary), then skips salary planning.
      await setSetupBalance(db, 40 * K);

      // User logs a ₹500 expense before planning salary later from the Today card.
      const expenseCats = await listCategories(db, 'expense');
      await createTransaction(db, {
        type: 'expense',
        category_id: expenseCats[0].id,
        amount: 50_000,
        note: 'Coffee',
        date: today,
      });

      const incomeCats = await listCategories(db, 'income');
      const savingCats = await listCategories(db, 'saving');
      await savePaydayPlan(db, {
        cycle,
        income: 30 * K,
        split: { needs: 50, wants: 30, savings: 20 },
        salaryCategoryId: incomeCats[0].id,
        savingsCategoryId: savingCats[0].id,
        receivedOn: today,
      });
      await reapplySetupBalance(db, 30 * K, cycle, cycle.start);

      const worth = await getNetWorth(db);
      // ₹40k − ₹500 coffee − ₹6k moved aside = ₹33.5k in hand; ₹6k in savings; ₹39.5k total.
      expect(worth.inHand).toBe(3_350_000);
      expect(worth.savings).toBe(6 * K);
      expect(worth.total).toBe(3_950_000);
    } finally {
      db.close();
    }
  });

  it('3b. planning next cycle first does not discard setup balance adjustment for the setup cycle', async () => {
    const db = await createTestDb();
    try {
      const now = new Date();
      const today = toISODate(now);
      const current = cycleFor(now, 1);
      const next = shiftCycle(current, 1, 1);
      const incomeCats = await listCategories(db, 'income');
      const savingCats = await listCategories(db, 'saving');

      await setSetupBalance(db, 40 * K);

      // Plan next month first.
      await savePaydayPlan(db, {
        cycle: next,
        income: 30 * K,
        split: { needs: 50, wants: 30, savings: 20 },
        salaryCategoryId: incomeCats[0].id,
        savingsCategoryId: savingCats[0].id,
        receivedOn: next.start,
      });
      await reapplySetupBalance(db, 30 * K, next, current.start);

      // Now plan the setup (current) cycle.
      await savePaydayPlan(db, {
        cycle: current,
        income: 30 * K,
        split: { needs: 50, wants: 30, savings: 20 },
        salaryCategoryId: incomeCats[0].id,
        savingsCategoryId: savingCats[0].id,
        receivedOn: today,
      });
      await reapplySetupBalance(db, 30 * K, current, current.start);

      const worth = await getNetWorth(db);
      // Setup ₹40k + next month ₹30k − ₹12k total moved to savings = ₹58k in hand, ₹12k savings, ₹70k total.
      expect(worth.inHand).toBe(58 * K);
      expect(worth.savings).toBe(12 * K);
      expect(worth.total).toBe(70 * K);
    } finally {
      db.close();
    }
  });

  it('4. removing a top-up undoes its investment entry, saving transaction, and pot withdrawal', async () => {
    const db = await createTestDb();
    try {
      const today = toISODate(new Date());
      const potId = await savePot(db, { name: 'Emergency', emoji: '🛟', rate_bp: 0, compounding: 'quarterly' });
      await addPotMove(db, { kind: 'set', pot_id: potId, amount: 20 * K, date: today });

      const mfId = await saveInvestment(
        db,
        {
          name: 'Nifty 50',
          kind: 'mf',
          amount: 10 * K,
          rate_bp: 1200,
          compounding: 'yearly',
          start_date: today,
          maturity_date: null,
        },
        { funding: null }
      );

      // Add a pot-funded top-up and a month-funded top-up.
      await addTopUp(db, { id: mfId, kind: 'mf', name: 'Nifty 50' }, 5 * K, today, potId);
      await addTopUp(db, { id: mfId, kind: 'mf', name: 'Nifty 50' }, 3 * K, today, 'month');

      let inv = await getInvestment(db, mfId);
      expect(inv?.topUps).toHaveLength(2);
      expect((await getPot(db, potId))?.summary.balance).toBe(15 * K);

      // Remove both top-ups.
      for (const t of inv!.topUps) {
        await removeTopUp(db, t.id);
      }

      inv = await getInvestment(db, mfId);
      expect(inv?.topUps).toHaveLength(0);
      expect(inv?.summary.invested).toBe(10 * K);
      expect((await getPot(db, potId))?.summary.balance).toBe(20 * K);

      const txCount = await db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM transactions WHERE type = 'saving'");
      expect(txCount?.n).toBe(0);

      const worth = await getNetWorth(db);
      expect(worth.savings).toBe(20 * K);
      expect(worth.investments).toBe(10 * K);
    } finally {
      db.close();
    }
  });

  it('5. coach "My savings" matches Savings + Invested on the Savings tab', async () => {
    const db = await createTestDb();
    try {
      const today = toISODate(new Date());
      const potId = await savePot(db, { name: 'SBI Savings', emoji: '🏦', rate_bp: 0, compounding: 'quarterly' });
      await addPotMove(db, { kind: 'set', pot_id: potId, amount: 25 * K, date: today });
      // Withdraw ₹5k back to In hand.
      await addPotMove(db, { kind: 'withdraw', pot_id: potId, amount: 5 * K, date: today });

      // Put ₹10k from the pot into an FD (so pot has ₹10k left, FD has ₹10k).
      await saveInvestment(
        db,
        {
          name: 'SBI FD',
          kind: 'fd',
          amount: 10 * K,
          rate_bp: 700,
          compounding: 'quarterly',
          start_date: today,
          maturity_date: '2027-12-02',
        },
        { funding: potId }
      );

      const worth = await getNetWorth(db);
      const snapshot = await loadSnapshot(db);
      expect(snapshot.totalSavedAllTime).toBe(worth.savings + worth.investments);
      expect(snapshot.totalSavedAllTime).toBe(20 * K);

      const answer = mySavings(snapshot, (m) => `₹${m / 100}`);
      expect(answer.lines[0]).toBe('You have ₹20000 saved & invested in total.');
    } finally {
      db.close();
    }
  });

  it('6. deleting an investment with undoFunding restores the pot and removes linked savings/top-up entries', async () => {
    const db = await createTestDb();
    try {
      const today = toISODate(new Date());
      const potId = await savePot(db, { name: 'SBI Savings', emoji: '🏦', rate_bp: 0, compounding: 'quarterly' });
      await addPotMove(db, { kind: 'set', pot_id: potId, amount: 50 * K, date: today });

      const fdId = await saveInvestment(
        db,
        {
          name: 'Accidental FD',
          kind: 'fd',
          amount: 20 * K,
          rate_bp: 700,
          compounding: 'quarterly',
          start_date: today,
          maturity_date: '2027-12-02',
        },
        { funding: potId }
      );
      await addTopUp(db, { id: fdId, kind: 'fd', name: 'Accidental FD' }, 5 * K, today, potId);

      expect((await getPot(db, potId))?.summary.balance).toBe(25 * K);

      await removeInvestment(db, fdId, { undoFunding: true });

      expect(await getInvestment(db, fdId)).toBeNull();
      expect((await getPot(db, potId))?.summary.balance).toBe(50 * K);
      expect(await unassignedSavings(db)).toEqual({ total: 0, count: 0 });

      const worth = await getNetWorth(db);
      expect(worth).toMatchObject({ inHand: 0, savings: 50 * K, investments: 0, total: 50 * K });
    } finally {
      db.close();
    }
  });

  it('7. daily wages: budget comes only from money earned (interest payouts excluded)', async () => {
    const db = await createTestDb();
    try {
      const today = toISODate(new Date());
      await setPayFrequency(db, 'daily');
      await setPaySplit(db, { needs: 50, wants: 30, savings: 20 });

      // Nothing earned yet → no budget at all.
      expect((await loadToday(db, today)).budget).toBeNull();

      const incomeCats = await listCategories(db, 'income');
      const expenseCats = await listCategories(db, 'expense');
      await createTransaction(db, { type: 'income', category_id: incomeCats[0].id, amount: 600 * 100, note: 'Pay', date: today });
      await createTransaction(db, { type: 'expense', category_id: expenseCats[0].id, amount: 100 * 100, note: 'tea', date: today });

      // An FD paying out interest today must not become "spending money".
      const fdId = await saveInvestment(
        db,
        { name: 'FD', kind: 'fd', amount: 20 * K, rate_bp: 700, compounding: 'quarterly', start_date: '2025-01-01', maturity_date: today },
        { funding: null }
      );
      const fd = (await getInvestment(db, fdId))!;
      await closeInvestment(db, { ...fd, summary: { ...fd.summary, gain: 5 * K } }, today);

      const schedule = await getPaySchedule(db);
      const plan = await getPeriodPlan(db, periodFor(new Date(), schedule), schedule);
      expect(plan?.income).toBe(600 * 100);

      const t = await loadToday(db, today);
      expect(t.nextPayday).toBeNull();
      expect(t.budget).toBe(480 * 100); // 80% of ₹600, all of it for today
      expect(t.left).toBe(380 * 100);
    } finally {
      db.close();
    }
  });

  it('8. spending straight from a savings account: account & Savings drop, spending money unchanged, linked on edit/delete', async () => {
    const db = await createTestDb();
    try {
      const today = toISODate(new Date());
      const potId = await savePot(db, { name: 'SBI Savings', emoji: '🏦', rate_bp: 0, compounding: 'quarterly' });
      const now = new Date();
      const yesterday = toISODate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
      await addPotMove(db, { kind: 'set', pot_id: potId, amount: 10 * K, date: yesterday });
      const before = await getNetWorth(db);

      const expenseCats = await listCategories(db, 'expense');
      const spendId = await createTransaction(db, {
        type: 'expense',
        category_id: expenseCats[0].id,
        amount: 2 * K,
        note: 'Hospital',
        date: today,
        pot_id: potId,
      });

      expect((await getPot(db, potId))?.summary.balance).toBe(8 * K);
      const after = await getNetWorth(db);
      expect(after.inHand).toBe(before.inHand); // paid from savings, not spending money
      expect(after.savings).toBe(before.savings - 2 * K);
      expect(after.total).toBe(before.total - 2 * K);
      expect((await potHistory(db, potId))[0]).toMatchObject({ kind: 'spent', amount: 2 * K, note: 'Hospital' });

      // It still counts against today's spending (owner's choice).
      expect((await loadToday(db, today)).spentToday).toBe(2 * K);

      // Edit the amount → account follows.
      await updateTransaction(db, spendId, {
        type: 'expense',
        category_id: expenseCats[0].id,
        amount: 3 * K,
        note: 'Hospital',
        date: today,
      });
      expect((await getPot(db, potId))?.summary.balance).toBe(7 * K);

      // Delete → money is back in the account.
      await deleteTransaction(db, spendId);
      expect((await getPot(db, potId))?.summary.balance).toBe(10 * K);
      expect(await getNetWorth(db)).toMatchObject({ inHand: before.inHand, savings: before.savings, total: before.total });
    } finally {
      db.close();
    }
  });

  it('9. Activity shows account withdrawals, moves, corrections and investment events (no duplicates)', async () => {
    const db = await createTestDb();
    try {
      const now = new Date();
      const today = toISODate(now);
      const yesterday = toISODate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
      const sbi = await savePot(db, { name: 'SBI', emoji: '🏦', rate_bp: 0, compounding: 'quarterly' });
      const cash = await savePot(db, { name: 'Cash', emoji: '💵', rate_bp: 0, compounding: 'quarterly' });
      await addPotMove(db, { kind: 'set', pot_id: sbi, amount: 10 * K, date: yesterday });
      await addPotMove(db, { kind: 'set', pot_id: sbi, amount: 12 * K, date: today });
      await addPotMove(db, { kind: 'withdraw', pot_id: sbi, amount: 1 * K, date: today });
      await addPotMove(db, { kind: 'transfer', pot_id: sbi, to_pot_id: cash, amount: 2 * K, date: today });
      await saveInvestment(
        db,
        { name: 'FD', kind: 'fd', amount: 5 * K, rate_bp: 700, compounding: 'quarterly', start_date: today, maturity_date: '2028-01-01' },
        { funding: sbi }
      );

      const fmt = (m: number) => `₹${m / 100}`;
      const all = await listActivity(db, undefined, fmt);
      const moves = all.flatMap((i) => (i.kind === 'move' ? [i.move] : []));
      const titles = moves.map((m) => m.title);

      expect(titles).toEqual(
        expect.arrayContaining(['Withdrawn from 🏦 SBI', '🏦 SBI → 💵 Cash', '🏦 SBI balance corrected', '🏦 Opened FD'])
      );
      // Today's correction: ₹10,000 → ₹12,000.
      expect(moves.find((m) => m.title === '🏦 SBI balance corrected' && m.date === today)?.detail).toBe('+₹2000 difference');
      // The FD's own account withdrawal isn't listed separately — the "Opened" entry says where it came from.
      expect(moves.find((m) => m.title === '🏦 Opened FD')?.detail).toBe('from 🏦 SBI');
      expect(moves.filter((m) => m.title.startsWith('Withdrawn')).length).toBe(1);

      // Filters: Moves = only these; Spend = no moves.
      expect((await listActivity(db, 'moves', fmt)).every((i) => i.kind === 'move')).toBe(true);
      expect((await listActivity(db, 'expense', fmt)).some((i) => i.kind === 'move')).toBe(false);
    } finally {
      db.close();
    }
  });

  it('10. changing an entry type (saving <-> spend) drops its account link instead of flipping it', async () => {
    const db = await createTestDb();
    try {
      const today = toISODate(new Date());
      const potId = await savePot(db, { name: 'SBI', emoji: '🏦', rate_bp: 0, compounding: 'quarterly' });
      const savingCats = await listCategories(db, 'saving');
      const expenseCats = await listCategories(db, 'expense');

      // Example 2: saved ₹1,000 into SBI, later edited into a spend → SBI back to 0 (not −1,000).
      const savedId = await createTransaction(db, {
        type: 'saving', category_id: savingCats[0].id, amount: K, note: '', date: today, pot_id: potId,
      });
      expect((await getPot(db, potId))?.summary.balance).toBe(K);
      await updateTransaction(db, savedId, {
        type: 'expense', category_id: expenseCats[0].id, amount: K, note: '', date: today,
      });
      expect((await getPot(db, potId))?.summary.balance).toBe(0);

      // Example 3: spent ₹2,000 from SBI, edited into a saving → link cleared, SBI not +2,000.
      const n = new Date();
      const yesterday = toISODate(new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1));
      await addPotMove(db, { kind: 'set', pot_id: potId, amount: 5 * K, date: yesterday }); // before today's entries
      const spentId = await createTransaction(db, {
        type: 'expense', category_id: expenseCats[0].id, amount: 2 * K, note: '', date: today, pot_id: potId,
      });
      expect((await getPot(db, potId))?.summary.balance).toBe(3 * K);
      await updateTransaction(db, spentId, {
        type: 'saving', category_id: savingCats[0].id, amount: 2 * K, note: '', date: today,
      });
      expect((await getPot(db, potId))?.summary.balance).toBe(5 * K);

      // Choosing an account again after switching is respected.
      await updateTransaction(db, spentId, {
        type: 'expense', category_id: expenseCats[0].id, amount: 2 * K, note: '', date: today, pot_id: potId,
      });
      expect((await getPot(db, potId))?.summary.balance).toBe(3 * K);

      // Same type, no account passed → link kept (amount edit).
      await updateTransaction(db, spentId, {
        type: 'expense', category_id: expenseCats[0].id, amount: K, note: '', date: today,
      });
      expect((await getPot(db, potId))?.summary.balance).toBe(4 * K);
    } finally {
      db.close();
    }
  });

  it('11. marking a bill paid twice (double tap / stale screen) records only one expense', async () => {
    const db = await createTestDb();
    try {
      const today = toISODate(new Date());
      const expenseCats = await listCategories(db, 'expense');
      const billId = await saveBill(db, { name: 'Rent', amount: 15 * K, category_id: expenseCats[0].id, due_day: 1 });
      const bill = (await getBill(db, Number(billId)))!;
      const count = async () =>
        (await db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM transactions WHERE note = 'Rent'"))!.n;

      // Two taps at the same time, then a third later.
      await Promise.all([markBillPaid(db, bill, today, today), markBillPaid(db, bill, today, today)]);
      await markBillPaid(db, bill, today, today);
      expect(await count()).toBe(1);

      // "Mark unpaid" removes that single expense — nothing left behind.
      await unmarkBillPaid(db, bill.id, today);
      expect(await count()).toBe(0);
    } finally {
      db.close();
    }
  });

  it('12. closing an account keeps its history — other accounts and totals do not change', async () => {
    const db = await createTestDb();
    try {
      const today = toISODate(new Date());
      const savingCats = await listCategories(db, 'saving');
      const expenseCats = await listCategories(db, 'expense');
      const sbi = await savePot(db, { name: 'SBI', emoji: '🏦', rate_bp: 0, compounding: 'quarterly' });
      const hdfc = await savePot(db, { name: 'HDFC', emoji: '🏦', rate_bp: 0, compounding: 'quarterly' });
      await createTransaction(db, { type: 'saving', category_id: savingCats[0].id, amount: 10 * K, note: '', date: today, pot_id: sbi });
      await addPotMove(db, { kind: 'transfer', pot_id: sbi, to_pot_id: hdfc, amount: 3 * K, date: today });
      await addPotMove(db, { kind: 'withdraw', pot_id: hdfc, amount: K, date: today });
      await createTransaction(db, { type: 'expense', category_id: expenseCats[0].id, amount: K, note: '', date: today, pot_id: hdfc });
      const before = await getNetWorth(db);
      expect((await getPot(db, sbi))?.summary.balance).toBe(7 * K);
      expect((await getPot(db, hdfc))?.summary.balance).toBe(K);

      // Close HDFC: its last ₹1,000 goes to spending money, then it's hidden.
      await addPotMove(db, { kind: 'withdraw', pot_id: hdfc, amount: K, date: today, note: 'Account closed' });
      await closePot(db, hdfc);

      expect((await getPot(db, sbi))?.summary.balance).toBe(7 * K); // SBI untouched (was +3k with old delete)
      expect((await listPots(db)).map((p) => p.name)).toEqual(['SBI']);
      expect((await getPot(db, hdfc))?.archived).toBe(1); // still viewable
      const after = await getNetWorth(db);
      expect(after.total).toBe(before.total);
      expect(after.savings).toBe(before.savings - K);
      expect(after.inHand).toBe(before.inHand + K);
    } finally {
      db.close();
    }
  });

  it('13. closing an investment uses what really came back: losses lower Total money, not a spend', async () => {
    const db = await createTestDb();
    try {
      const today = toISODate(new Date());
      // A mutual fund of ₹1,00,000 already invested before Vault (nothing else changes when added).
      const mfId = await saveInvestment(
        db,
        { name: 'MF', kind: 'mf', amount: 100 * K, rate_bp: 0, compounding: 'yearly', start_date: today, maturity_date: null },
        { funding: null }
      );
      const before = await getNetWorth(db);
      const spentBefore = (await loadToday(db, today)).spentToday;

      // Sold for ₹80,000.
      await closeInvestment(db, (await getInvestment(db, mfId))!, today, { received: 80 * K });
      const after = await getNetWorth(db);
      expect(after.investments).toBe(before.investments - 100 * K);
      expect(after.inHand).toBe(before.inHand + 80 * K); // only what reached the bank
      expect(after.total).toBe(before.total - 20 * K); // the ₹20,000 loss
      expect((await loadToday(db, today)).spentToday).toBe(spentBefore); // not a spend
      expect((await getInvestment(db, mfId))?.received).toBe(80 * K);

      // An FD broken early for more than was put in: the real gain becomes Interest income.
      const fdId = await saveInvestment(
        db,
        { name: 'FD', kind: 'fd', amount: 50 * K, rate_bp: 0, compounding: 'quarterly', start_date: today, maturity_date: '2099-01-01' },
        { funding: null }
      );
      const mid = await getNetWorth(db);
      const txId = await closeInvestment(db, (await getInvestment(db, fdId))!, today, { received: 51 * K });
      const interest = await db.getFirstAsync<{ amount: number }>('SELECT amount FROM transactions WHERE id = ?', txId);
      expect(interest?.amount).toBe(K);
      expect((await getNetWorth(db)).total).toBe(mid.total + K);

      // Drive / file backup keeps the amount received.
      const totalBefore = (await getNetWorth(db)).total;
      await restoreBackup(db, JSON.parse(JSON.stringify(await createBackup(db))));
      expect((await getInvestment(db, mfId))?.received).toBe(80 * K);
      expect((await getNetWorth(db)).total).toBe(totalBefore);
    } finally {
      db.close();
    }
  });

  it('14. M3–M7: linked savings entries are protected, newer backups refused, plans follow payday, account limits', async () => {
    const db = await createTestDb();
    try {
      const today = toISODate(new Date());
      const savingCats = await listCategories(db, 'saving');
      const incomeCats = await listCategories(db, 'income');

      // M3: the savings entry an FD created can't be edited or deleted on its own.
      const fdId = await saveInvestment(
        db,
        { name: 'SBI FD', kind: 'fd', amount: 10 * K, rate_bp: 700, compounding: 'quarterly', start_date: today, maturity_date: '2099-01-01' },
        { funding: 'month' }
      );
      const txId = (await getInvestment(db, fdId))!.saving_tx_id!;
      const before = await getNetWorth(db);
      await expect(deleteTransaction(db, txId)).rejects.toThrow('belongs to SBI FD');
      await expect(
        updateTransaction(db, txId, { type: 'saving', category_id: savingCats[0].id, amount: K, note: '', date: today })
      ).rejects.toThrow('belongs to SBI FD');
      expect(await getNetWorth(db)).toMatchObject({ inHand: before.inHand, savings: before.savings });

      // M4: a backup from a newer Vault is refused and nothing changes.
      const newer = { ...(await createBackup(db)), schemaVersion: SCHEMA_VERSION + 1, transactions: [] };
      await expect(restoreBackup(db, newer)).rejects.toThrow('newer version');
      expect((await getNetWorth(db)).total).toBe(before.total);

      // M5: payday 1st → 5th moves this month's plan to the new dates.
      await setPaydayDay(db, 1);
      const now = new Date();
      const oldCycle = cycleFor(now, 1);
      await savePaydayPlan(db, {
        cycle: oldCycle,
        income: 40 * K,
        split: { needs: 50, wants: 30, savings: 20 },
        salaryCategoryId: incomeCats[0].id,
        savingsCategoryId: null,
        receivedOn: oldCycle.start,
      });
      await setPaydayDay(db, 5);
      const mid = new Date((fromISO(oldCycle.start) + fromISO(oldCycle.end)) / 2);
      const newCycle = cycleFor(mid, 5);
      expect(await getPlanForCycle(db, oldCycle.start)).toBeNull();
      expect((await getPlanForCycle(db, newCycle.start))?.income).toBe(40 * K);

      // M7: investing more than an account holds is caught.
      const sbi = await savePot(db, { name: 'SBI', emoji: '🏦', rate_bp: 0, compounding: 'quarterly' });
      await addPotMove(db, { kind: 'set', pot_id: sbi, amount: 10 * K, date: today });
      expect(await accountTooLow(db, sbi, 50 * K)).toEqual({ name: 'SBI', balance: 10 * K });
      expect(await accountTooLow(db, sbi, 10 * K)).toBeNull();
      expect(await accountTooLow(db, 'month', 50 * K)).toBeNull();
    } finally {
      db.close();
    }
  });

  it('15. a bill paid this month and then no longer tracked still counts in this month (L1)', async () => {
    const db = await createTestDb();
    try {
      const today = toISODate(new Date());
      const expenseCats = await listCategories(db, 'expense');
      const billId = Number(await saveBill(db, { name: 'Rent', amount: 15 * K, category_id: expenseCats[0].id, due_day: 1 }));
      const bill = (await getBill(db, billId))!;
      await markBillPaid(db, bill, today, today);
      await removeBill(db, billId);
      const occ = await listBillOccurrences(db, today, today);
      expect(occ).toHaveLength(1);
      expect(occ[0]).toMatchObject({ paid: true, dueDate: today });
      expect(occ[0].bill.amount).toBe(15 * K);
    } finally {
      db.close();
    }
  });
});
