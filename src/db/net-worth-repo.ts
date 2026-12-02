import type { SQLiteDatabase } from 'expo-sqlite';

import { summarize } from '@/domain/investments';
import { netWorth } from '@/domain/net-worth';
import { toISODate } from '@/lib/dates';

import { listInvestments } from './investments-repo';
import { getSetting, getTotals, setSetting } from './repo';

/** Money you had before you started logging in Vault (minor units). */
export const OPENING_BALANCE_KEY = 'opening_balance';

export async function getOpeningBalance(db: SQLiteDatabase) {
  const raw = await getSetting(db, OPENING_BALANCE_KEY);
  const n = raw === null ? NaN : Number(raw);
  return Number.isFinite(n) ? n : null;
}

export function setOpeningBalance(db: SQLiteDatabase, minor: number) {
  return setSetting(db, OPENING_BALANCE_KEY, String(Math.round(minor)));
}

/** Total money: in hand + savings + investments, from everything logged. */
export async function getNetWorth(db: SQLiteDatabase) {
  const [opening, totals, investments] = await Promise.all([
    getOpeningBalance(db),
    getTotals(db),
    listInvestments(db, { includeClosed: true }),
  ]);
  const today = toISODate(new Date());
  const result = netWorth({
    opening: opening ?? 0,
    totals,
    investments: investments.map((i) => ({
      status: i.status,
      renewed: i.renewed === 1,
      // A closed one's principal is what went in up to the day it closed.
      invested: i.status === 'closed' ? summarize(i, i.topUps, i.closed_at ?? today).invested : i.summary.invested,
      fromSavings:
        (i.saving_tx_id ? i.amount : 0) + i.topUps.reduce((t, u) => t + (u.transaction_id ? u.amount : 0), 0),
      value: i.summary.value,
    })),
  });
  return { ...result, totals, opening };
}
