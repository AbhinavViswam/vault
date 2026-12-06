import type { SQLiteDatabase } from 'expo-sqlite';

import type { IconName } from '@/components/icon';
import { potSummary } from '@/domain/pots';
import { KIND_INFO, summarize } from '@/domain/investments';

import { listInvestments } from './investments-repo';
import { listPots } from './pots-repo';
import { listTransactions } from './repo';
import type { PotMove, TransactionWithCategory, TxType } from './types';

/**
 * Something that isn't a transaction but still moved money: account withdrawals, moves between
 * accounts, balance corrections, and investment events (opened, top-up, closed, renewed).
 */
export type MoneyMove = {
  key: string;
  date: string;
  /** Orders entries on the same day (ISO timestamp). */
  seq: string;
  icon: IconName;
  title: string;
  detail: string;
  /** Shown on the right, already formatted by the caller from `amount` + `sign`. */
  amount: number;
  sign: '+' | '−' | '→' | '=' | '';
  /** Where tapping it goes. */
  href: { pathname: '/pot' | '/investment'; params: { id: string } };
};

export type ActivityItem = { kind: 'tx'; tx: TransactionWithCategory } | { kind: 'move'; move: MoneyMove };

/** Activity filter: one transaction type, "moves" (accounts & investments), or everything. */
export type ActivityFilter = TxType | 'moves' | undefined;

export async function listMoneyMoves(db: SQLiteDatabase, fmt: (minor: number) => string): Promise<MoneyMove[]> {
  const [moves, pots, investments, fundingIds] = await Promise.all([
    db.getAllAsync<PotMove>('SELECT * FROM pot_moves'),
    listPots(db, { includeArchived: true }),
    listInvestments(db, { includeClosed: true }),
    db.getAllAsync<{ id: number }>(
      `SELECT funding_move_id AS id FROM investments WHERE funding_move_id IS NOT NULL
       UNION SELECT funding_move_id FROM investment_topups WHERE funding_move_id IS NOT NULL`
    ),
  ]);
  const potById = new Map(pots.map((p) => [p.id, p]));
  const potName = (id: number | null) => {
    const p = id === null ? undefined : potById.get(id);
    return p ? `${p.emoji} ${p.name}` : 'an account';
  };
  // Money taken out of an account to pay for an investment is shown on the investment event instead.
  const funding = new Set(fundingIds.map((r) => r.id));
  const out: MoneyMove[] = [];

  for (const m of moves) {
    if (funding.has(m.id)) continue;
    const href = { pathname: '/pot' as const, params: { id: String(m.pot_id) } };
    if (m.kind === 'withdraw') {
      out.push({
        key: `m${m.id}`,
        date: m.date,
        seq: m.created_at,
        icon: 'arrow_downward',
        title: `Withdrawn from ${potName(m.pot_id)}`,
        detail: m.note || 'Back to spending money',
        amount: m.amount,
        sign: '',
        href,
      });
    } else if (m.kind === 'transfer') {
      out.push({
        key: `m${m.id}`,
        date: m.date,
        seq: m.created_at,
        icon: 'swap_horiz',
        title: `${potName(m.pot_id)} → ${potName(m.to_pot_id)}`,
        detail: m.note || 'Moved between accounts',
        amount: m.amount,
        sign: '→',
        href,
      });
    } else {
      // Balance correction: show the difference it made.
      const pot = potById.get(m.pot_id);
      const before = pot
        ? potSummary(
            pot,
            pot.flows.filter((f) => f.date < m.date || (f.date === m.date && (f.seq ?? '') < m.created_at)),
            m.date
          ).balance
        : null;
      const diff = before === null ? null : m.amount - before;
      out.push({
        key: `m${m.id}`,
        date: m.date,
        seq: m.created_at,
        icon: 'fact_check',
        title: `${potName(m.pot_id)} balance corrected`,
        detail: diff === null || diff === 0 ? 'Matches your bank' : `${diff > 0 ? '+' : '−'}${fmt(Math.abs(diff))} difference`,
        amount: m.amount,
        sign: '=',
        href,
      });
    }
  }

  for (const i of investments) {
    const info = KIND_INFO[i.kind];
    const href = { pathname: '/investment' as const, params: { id: String(i.id) } };
    const paidFrom = i.funding_move_id
      ? `from ${potName(moves.find((m) => m.id === i.funding_move_id)?.pot_id ?? null)}`
      : i.saving_tx_id
        ? 'from this month’s money'
        : 'already invested before';
    out.push({
      key: `i${i.id}`,
      date: i.start_date,
      seq: i.created_at,
      icon: 'account_balance',
      title: `${info.emoji} Opened ${i.name}`,
      detail: `${info.recurring ? 'Monthly · ' : ''}${paidFrom}`,
      amount: i.amount,
      sign: '',
      href,
    });
    for (const t of i.topUps) {
      out.push({
        key: `t${t.id}`,
        date: t.date,
        seq: t.date,
        icon: 'add_circle',
        title: `${info.emoji} Added to ${i.name}`,
        detail: t.funding_move_id ? 'From a savings account' : t.transaction_id ? 'From this month’s money' : 'Top-up',
        amount: t.amount,
        sign: '',
        href,
      });
    }
    if (i.status === 'closed' && i.closed_at) {
      const s = summarize(i, i.topUps, i.closed_at);
      out.push({
        key: `c${i.id}`,
        date: i.closed_at,
        seq: `${i.closed_at}~`,
        icon: i.renewed ? 'autorenew' : 'task_alt',
        title: `${info.emoji} ${i.name} ${i.renewed ? 'renewed' : 'closed'}`,
        detail: i.renewed
          ? 'Rolled into a new one'
          : i.received !== null && i.received < s.invested
            ? `Got back ${fmt(i.received)} · lost ${fmt(s.invested - i.received)}`
            : 'Money back to you (interest shows under Income)',
        amount: s.invested,
        sign: '',
        href,
      });
    }
  }
  return out;
}

/** Everything for the Activity tab, newest first. */
export async function listActivity(
  db: SQLiteDatabase,
  filter: ActivityFilter,
  fmt: (minor: number) => string
): Promise<ActivityItem[]> {
  const wantTx = filter !== 'moves';
  const wantMoves = filter === undefined || filter === 'moves' || filter === 'saving';
  const [txs, moves] = await Promise.all([
    wantTx ? listTransactions(db, { type: filter }) : Promise.resolve([]),
    wantMoves ? listMoneyMoves(db, fmt) : Promise.resolve([]),
  ]);
  const items: { date: string; seq: string; item: ActivityItem }[] = [
    ...txs.map((tx) => ({ date: tx.date, seq: tx.created_at, item: { kind: 'tx' as const, tx } })),
    ...moves.map((move) => ({ date: move.date, seq: move.seq, item: { kind: 'move' as const, move } })),
  ];
  return items.sort((a, b) => b.date.localeCompare(a.date) || b.seq.localeCompare(a.seq)).map((x) => x.item);
}
