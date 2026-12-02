import type { SQLiteDatabase } from 'expo-sqlite';

import { potExtra, potSummary, type PotFlow, type PotSummary } from '@/domain/pots';
import type { Compounding } from '@/domain/investments';
import { toISODate } from '@/lib/dates';

import type { Pot, PotMove } from './types';

/** One line in a pot's history. */
export type PotEntry =
  | { kind: 'deposit'; id: number; date: string; amount: number; note: string }
  | { kind: 'withdraw' | 'set'; id: number; date: string; amount: number; note: string }
  | { kind: 'transfer-in' | 'transfer-out'; id: number; date: string; amount: number; note: string; otherPot: string };

export type PotView = Pot & { summary: PotSummary; flows: PotFlow[]; extra: number };

export type PotInput = { name: string; emoji: string; rate_bp: number; compounding: Compounding };

async function loadFlows(db: SQLiteDatabase) {
  const [deposits, moves] = await Promise.all([
    db.getAllAsync<{ id: number; pot_id: number; date: string; amount: number; note: string; created_at: string }>(
      "SELECT id, pot_id, date, amount, note, created_at FROM transactions WHERE type = 'saving' AND pot_id IS NOT NULL"
    ),
    db.getAllAsync<PotMove>('SELECT * FROM pot_moves ORDER BY date, id'),
  ]);
  return { deposits, moves };
}

function flowsFor(potId: number, data: Awaited<ReturnType<typeof loadFlows>>): PotFlow[] {
  const flows: PotFlow[] = data.deposits
    .filter((d) => d.pot_id === potId)
    .map((d) => ({ kind: 'deposit', date: d.date, amount: d.amount, seq: d.created_at }));
  for (const m of data.moves) {
    if (m.kind === 'transfer') {
      if (m.pot_id === potId) flows.push({ kind: 'transfer-out', date: m.date, amount: m.amount, seq: m.created_at });
      if (m.to_pot_id === potId) flows.push({ kind: 'transfer-in', date: m.date, amount: m.amount, seq: m.created_at });
    } else if (m.pot_id === potId) {
      flows.push({ kind: m.kind, date: m.date, amount: m.amount, seq: m.created_at });
    }
  }
  return flows;
}

/** Pots with today's balance, biggest first. */
export async function listPots(db: SQLiteDatabase, opts: { includeArchived?: boolean } = {}): Promise<PotView[]> {
  const [pots, data] = await Promise.all([
    db.getAllAsync<Pot>(`SELECT * FROM pots ${opts.includeArchived ? '' : 'WHERE archived = 0'} ORDER BY id`),
    loadFlows(db),
  ]);
  const today = toISODate(new Date());
  return pots
    .map((p) => {
      const flows = flowsFor(p.id, data);
      const summary = potSummary(p, flows, today);
      return { ...p, flows, summary, extra: potExtra(summary, flows, today) };
    })
    .sort((a, b) => b.summary.balance - a.summary.balance);
}

export async function getPot(db: SQLiteDatabase, id: number) {
  return (await listPots(db, { includeArchived: true })).find((p) => p.id === id) ?? null;
}

/** For "Total money": all withdrawals, and interest/corrections across pots. */
export async function potTotals(db: SQLiteDatabase) {
  const pots = await listPots(db, { includeArchived: true });
  const withdrawals = await db.getFirstAsync<{ total: number | null }>(
    "SELECT SUM(amount) AS total FROM pot_moves WHERE kind = 'withdraw'"
  );
  return { withdrawals: withdrawals?.total ?? 0, extra: pots.reduce((t, p) => t + p.extra, 0) };
}

/** Savings entries that aren't in any pot yet (excluding ones that paid for an investment). */
export async function unassignedSavings(db: SQLiteDatabase) {
  const row = await db.getFirstAsync<{ total: number | null; n: number }>(
    `SELECT SUM(amount) AS total, COUNT(*) AS n FROM transactions
     WHERE type = 'saving' AND pot_id IS NULL
       AND id NOT IN (SELECT saving_tx_id FROM investments WHERE saving_tx_id IS NOT NULL)
       AND id NOT IN (SELECT transaction_id FROM investment_topups WHERE transaction_id IS NOT NULL)`
  );
  return { total: row?.total ?? 0, count: row?.n ?? 0 };
}

/** Puts all not-yet-assigned savings into a pot. */
export async function assignUnassigned(db: SQLiteDatabase, potId: number) {
  await db.runAsync(
    `UPDATE transactions SET pot_id = ? WHERE type = 'saving' AND pot_id IS NULL
       AND id NOT IN (SELECT saving_tx_id FROM investments WHERE saving_tx_id IS NOT NULL)
       AND id NOT IN (SELECT transaction_id FROM investment_topups WHERE transaction_id IS NOT NULL)`,
    potId
  );
}

export async function savePot(db: SQLiteDatabase, input: PotInput, id?: number) {
  if (id) {
    await db.runAsync(
      'UPDATE pots SET name = ?, emoji = ?, rate_bp = ?, compounding = ? WHERE id = ?',
      input.name,
      input.emoji,
      input.rate_bp,
      input.compounding,
      id
    );
    return id;
  }
  const res = await db.runAsync(
    'INSERT INTO pots (name, emoji, rate_bp, compounding) VALUES (?, ?, ?, ?)',
    input.name,
    input.emoji,
    input.rate_bp,
    input.compounding
  );
  return res.lastInsertRowId;
}

/**
 * Deletes a pot. Savings that were in it stay in your history (just not in a pot);
 * its withdrawals/transfers/corrections are removed.
 */
export async function removePot(db: SQLiteDatabase, id: number) {
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE transactions SET pot_id = NULL WHERE pot_id = ?', id);
    await db.runAsync('DELETE FROM pot_moves WHERE pot_id = ? OR to_pot_id = ?', id, id);
    await db.runAsync('DELETE FROM pots WHERE id = ?', id);
  });
}

export async function addPotMove(
  db: SQLiteDatabase,
  move: { kind: PotMove['kind']; pot_id: number; to_pot_id?: number | null; amount: number; date: string; note?: string }
) {
  const res = await db.runAsync(
    'INSERT INTO pot_moves (kind, pot_id, to_pot_id, amount, date, note) VALUES (?, ?, ?, ?, ?, ?)',
    move.kind,
    move.pot_id,
    move.to_pot_id ?? null,
    move.amount,
    move.date,
    move.note ?? ''
  );
  return res.lastInsertRowId;
}

export function removePotMove(db: SQLiteDatabase, id: number) {
  return db.runAsync('DELETE FROM pot_moves WHERE id = ?', id);
}

/** A pot's history, newest first. */
export async function potHistory(db: SQLiteDatabase, potId: number): Promise<PotEntry[]> {
  const [deposits, moves, pots] = await Promise.all([
    db.getAllAsync<{ id: number; date: string; amount: number; note: string; category: string; created_at: string }>(
      `SELECT t.id, t.date, t.amount, t.note, c.name AS category, t.created_at FROM transactions t JOIN categories c ON c.id = t.category_id
       WHERE t.type = 'saving' AND t.pot_id = ?`,
      potId
    ),
    db.getAllAsync<PotMove>('SELECT * FROM pot_moves WHERE pot_id = ? OR to_pot_id = ?', potId, potId),
    db.getAllAsync<{ id: number; name: string }>('SELECT id, name FROM pots'),
  ]);
  const name = (id: number | null) => pots.find((p) => p.id === id)?.name ?? 'another pot';
  const entries: { entry: PotEntry; seq: string }[] = deposits.map((d) => ({
    seq: d.created_at,
    entry: {
      kind: 'deposit',
      id: d.id,
      date: d.date,
      amount: d.amount,
      note: d.note || d.category,
    },
  }));
  for (const m of moves) {
    if (m.kind === 'transfer') {
      const out = m.pot_id === potId;
      entries.push({
        seq: m.created_at,
        entry: {
          kind: out ? 'transfer-out' : 'transfer-in',
          id: m.id,
          date: m.date,
          amount: m.amount,
          note: m.note,
          otherPot: name(out ? m.to_pot_id : m.pot_id),
        },
      });
    } else {
      entries.push({ seq: m.created_at, entry: { kind: m.kind, id: m.id, date: m.date, amount: m.amount, note: m.note } });
    }
  }
  return entries
    .sort((a, b) => b.entry.date.localeCompare(a.entry.date) || b.seq.localeCompare(a.seq) || b.entry.id - a.entry.id)
    .map((x) => x.entry);
}
