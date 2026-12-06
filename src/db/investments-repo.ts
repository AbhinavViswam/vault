import type { SQLiteDatabase } from 'expo-sqlite';

import { addMonthsISO, monthsBetween, summarize, type InvestmentSummary } from '@/domain/investments';
import { toISODate } from '@/lib/dates';

import { addPotMove } from './pots-repo';
import type { Investment, InvestmentTopUp, TxType } from './types';

export type InvestmentWithTopUps = Investment & { topUps: InvestmentTopUp[] };
export type InvestmentView = InvestmentWithTopUps & { summary: InvestmentSummary };

export type InvestmentInput = Pick<
  Investment,
  'name' | 'kind' | 'amount' | 'rate_bp' | 'compounding' | 'start_date' | 'maturity_date'
>;

function withSummary(inv: InvestmentWithTopUps, today: string): InvestmentView {
  return { ...inv, summary: summarize(inv, inv.topUps, today) };
}

async function attachTopUps(db: SQLiteDatabase, list: Investment[]) {
  if (list.length === 0) return [];
  const topUps = await db.getAllAsync<InvestmentTopUp>(
    `SELECT * FROM investment_topups WHERE investment_id IN (${list.map(() => '?').join(', ')}) ORDER BY date, id`,
    list.map((i) => i.id)
  );
  return list.map((i) => ({ ...i, topUps: topUps.filter((t) => t.investment_id === i.id) }));
}

/** Investments with today's value. Active ones first, soonest maturity first. */
export async function listInvestments(db: SQLiteDatabase, opts: { includeClosed?: boolean } = {}) {
  const rows = await db.getAllAsync<Investment>(
    `SELECT * FROM investments ${opts.includeClosed ? '' : "WHERE status = 'active'"}
     ORDER BY status, maturity_date IS NULL, maturity_date, created_at`
  );
  const today = toISODate(new Date());
  return (await attachTopUps(db, rows)).map((i) => withSummary(i, today));
}

export async function getInvestment(db: SQLiteDatabase, id: number) {
  const row = await db.getFirstAsync<Investment>('SELECT * FROM investments WHERE id = ?', id);
  if (!row) return null;
  const [inv] = await attachTopUps(db, [row]);
  return withSummary(inv, toISODate(new Date()));
}

/** Finds (or creates) a category by name, e.g. "Fixed deposit" or "Interest". */
async function categoryId(db: SQLiteDatabase, type: TxType, names: string[]) {
  for (const name of names) {
    const row = await db.getFirstAsync<{ id: number }>(
      'SELECT id FROM categories WHERE type = ? AND name = ? COLLATE NOCASE',
      type,
      name
    );
    if (row) return row.id;
  }
  const res = await db.runAsync(
    `INSERT INTO categories (name, type, bucket) VALUES (?, ?, ?)`,
    names[0],
    type,
    type === 'saving' ? 'savings' : null
  );
  return res.lastInsertRowId;
}

function savingCategory(db: SQLiteDatabase, kind: Investment['kind']) {
  return categoryId(db, 'saving', kind === 'fd' || kind === 'rd' ? ['Fixed deposit', 'Investments'] : ['Investments']);
}

/**
 * Where the money for an investment came from:
 * - `undefined`/`null`: already invested before — nothing else changes
 * - `'month'`: this month's money (In hand) — recorded as a saving
 * - a pot id: taken out of that savings pot
 */
export type Funding = null | 'month' | number;

async function recordFunding(
  db: SQLiteDatabase,
  inv: Pick<Investment, 'kind' | 'name'>,
  amount: number,
  date: string,
  funding: Funding | undefined
) {
  if (funding === null || funding === undefined) return { txId: null, moveId: null };
  // Money out of a pot goes through "In hand" into the investment, so totals stay exact:
  // pot −X, then a saving of X that's locked inside the investment.
  const moveId =
    typeof funding === 'number'
      ? await addPotMove(db, { kind: 'withdraw', pot_id: funding, amount, date, note: `Moved to ${inv.name}` })
      : null;
  return { txId: await recordSaving(db, inv, amount, date), moveId };
}

async function recordSaving(db: SQLiteDatabase, inv: Pick<Investment, 'kind' | 'name'>, amount: number, date: string) {
  const res = await db.runAsync(
    'INSERT INTO transactions (type, category_id, amount, note, date) VALUES (?, ?, ?, ?, ?)',
    'saving',
    await savingCategory(db, inv.kind),
    amount,
    inv.name,
    date
  );
  return res.lastInsertRowId;
}

/**
 * Creates or updates an investment. On create, `fromSavings` records the lump sum as a
 * Savings transaction so it counts toward this cycle's savings plan.
 */
export async function saveInvestment(
  db: SQLiteDatabase,
  input: InvestmentInput,
  opts: { id?: number; funding?: Funding } = {}
) {
  if (opts.id) {
    const id = opts.id;
    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `UPDATE investments SET name = ?, kind = ?, amount = ?, rate_bp = ?, compounding = ?, start_date = ?, maturity_date = ?
         WHERE id = ?`,
        input.name,
        input.kind,
        input.amount,
        input.rate_bp,
        input.compounding,
        input.start_date,
        input.maturity_date,
        id
      );
      // Keep the pot withdrawal that paid for it in step too.
      await db.runAsync(
        `UPDATE pot_moves SET amount = ?, date = ?, note = ? WHERE id = (SELECT funding_move_id FROM investments WHERE id = ?)`,
        input.amount,
        input.start_date,
        `Moved to ${input.name}`,
        id
      );
      // Keep the linked savings entry in step with the investment.
      await db.runAsync(
        `UPDATE transactions SET amount = ?, date = ?, note = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = (SELECT saving_tx_id FROM investments WHERE id = ?)`,
        input.amount,
        input.start_date,
        input.name,
        id
      );
    });
    return id;
  }

  let newId = 0;
  await db.withTransactionAsync(async () => {
    const { txId, moveId } = await recordFunding(db, input, input.amount, input.start_date, opts.funding);
    const res = await db.runAsync(
      `INSERT INTO investments (name, kind, amount, rate_bp, compounding, start_date, maturity_date, saving_tx_id, funding_move_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      input.name,
      input.kind,
      input.amount,
      input.rate_bp,
      input.compounding,
      input.start_date,
      input.maturity_date,
      txId,
      moveId
    );
    newId = res.lastInsertRowId;
  });
  return newId;
}

/** Adds money to an investment (PPF deposit, extra MF units…). */
export async function addTopUp(
  db: SQLiteDatabase,
  inv: Pick<Investment, 'id' | 'kind' | 'name'>,
  amount: number,
  date: string,
  funding: Funding
) {
  await db.withTransactionAsync(async () => {
    const { txId, moveId } = await recordFunding(db, inv, amount, date, funding);
    await db.runAsync(
      'INSERT INTO investment_topups (investment_id, date, amount, transaction_id, funding_move_id) VALUES (?, ?, ?, ?, ?)',
      inv.id,
      date,
      amount,
      txId,
      moveId
    );
  });
}

/** Removes a top-up entered by mistake — along with the saving and pot withdrawal it created. */
export async function removeTopUp(db: SQLiteDatabase, topUpId: number) {
  await db.withTransactionAsync(async () => {
    const t = await db.getFirstAsync<InvestmentTopUp>('SELECT * FROM investment_topups WHERE id = ?', topUpId);
    if (!t) return;
    if (t.transaction_id) await db.runAsync('DELETE FROM transactions WHERE id = ?', t.transaction_id);
    if (t.funding_move_id) await db.runAsync('DELETE FROM pot_moves WHERE id = ?', t.funding_move_id);
    await db.runAsync('DELETE FROM investment_topups WHERE id = ?', topUpId);
  });
}

/** Records today's market value for a mutual fund, gold, etc. Pass null to go back to the estimate. */
export async function setCurrentValue(db: SQLiteDatabase, id: number, value: number | null, date: string) {
  await db.runAsync(
    'UPDATE investments SET current_value = ?, value_date = ? WHERE id = ?',
    value,
    value === null ? null : date,
    id
  );
}

/**
 * Closes an investment (matured or withdrawn early). `received` = what really came back (defaults
 * to the estimate). A gain is recorded as Interest income on `date`; a loss is kept on the
 * investment (`received` < principal) so Total money drops — it's never a spend.
 * Returns the income transaction id, if any.
 */
export async function closeInvestment(
  db: SQLiteDatabase,
  inv: InvestmentView,
  date: string,
  opts: { renewed?: boolean; received?: number } = {}
) {
  const received = opts.renewed ? null : (opts.received ?? null);
  const gain = received !== null ? received - inv.summary.invested : inv.summary.gain;
  let txId: number | null = null;
  await db.withTransactionAsync(async () => {
    // When renewed, the interest stays invested in the new one — it isn't cash income.
    if (gain > 0 && !opts.renewed) {
      const res = await db.runAsync(
        'INSERT INTO transactions (type, category_id, amount, note, date) VALUES (?, ?, ?, ?, ?)',
        'income',
        await categoryId(db, 'income', ['Interest']),
        gain,
        `${inv.name} interest`,
        date
      );
      txId = res.lastInsertRowId;
    }
    await db.runAsync(
      "UPDATE investments SET status = 'closed', closed_at = ?, payout_tx_id = ?, renewed = ?, received = ? WHERE id = ?",
      date,
      txId,
      opts.renewed ? 1 : 0,
      received,
      inv.id
    );
  });
  return txId;
}

/**
 * Renews a matured FD/RD for the same term: the old one closes (an FD's interest stays
 * invested; an RD's payout is recorded), and a new one starts on the maturity date with the full maturity value (FD) or the
 * same instalment (RD).
 */
export async function renewInvestment(db: SQLiteDatabase, inv: InvestmentView) {
  const start = inv.maturity_date ?? toISODate(new Date());
  const months = inv.maturity_date ? monthsBetween(inv.start_date, inv.maturity_date) : 12;
  // An FD rolls its whole value into the new one; an RD pays out and starts fresh instalments.
  const instalments = inv.kind === 'rd' || inv.kind === 'sip';
  await closeInvestment(db, inv, start, { renewed: !instalments });
  return saveInvestment(db, {
    name: inv.name,
    kind: inv.kind,
    amount: instalments ? inv.amount : inv.summary.value,
    rate_bp: inv.rate_bp,
    compounding: inv.compounding,
    start_date: start,
    maturity_date: addMonthsISO(start, Math.max(1, months)),
  });
}

/**
 * Deletes an investment. With `undoFunding: true`, also removes the saving/interest
 * transactions and pot withdrawals it (and its top-ups) created.
 */
export async function removeInvestment(
  db: SQLiteDatabase,
  id: number,
  opts: { undoFunding?: boolean } = {}
) {
  await db.withTransactionAsync(async () => {
    if (opts.undoFunding) {
      const inv = await db.getFirstAsync<Investment>('SELECT * FROM investments WHERE id = ?', id);
      const topUps = await db.getAllAsync<InvestmentTopUp>(
        'SELECT * FROM investment_topups WHERE investment_id = ?',
        id
      );
      for (const t of topUps) {
        if (t.transaction_id) await db.runAsync('DELETE FROM transactions WHERE id = ?', t.transaction_id);
        if (t.funding_move_id) await db.runAsync('DELETE FROM pot_moves WHERE id = ?', t.funding_move_id);
      }
      if (inv?.saving_tx_id) await db.runAsync('DELETE FROM transactions WHERE id = ?', inv.saving_tx_id);
      if (inv?.payout_tx_id) await db.runAsync('DELETE FROM transactions WHERE id = ?', inv.payout_tx_id);
      if (inv?.funding_move_id) await db.runAsync('DELETE FROM pot_moves WHERE id = ?', inv.funding_move_id);
    }
    await db.runAsync('DELETE FROM investment_topups WHERE investment_id = ?', id);
    await db.runAsync('DELETE FROM investments WHERE id = ?', id);
  });
}

/** Totals across active investments. */
export function portfolioTotals(list: InvestmentView[]) {
  return list
    .filter((i) => i.status === 'active')
    .reduce(
      (t, i) => ({ invested: t.invested + i.summary.invested, value: t.value + i.summary.value }),
      { invested: 0, value: 0 }
    );
}
