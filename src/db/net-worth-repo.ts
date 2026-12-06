import type { SQLiteDatabase } from 'expo-sqlite';

import { instalmentsFromHand, summarize } from '@/domain/investments';
import { netWorth, openingFor } from '@/domain/net-worth';
import { toISODate } from '@/lib/dates';

import { listInvestments } from './investments-repo';
import { potTotals } from './pots-repo';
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
  const [opening, totals, investments, pots] = await Promise.all([
    getOpeningBalance(db),
    getTotals(db),
    listInvestments(db, { includeClosed: true }),
    potTotals(db),
  ]);
  const today = toISODate(new Date());
  const result = netWorth({
    opening: opening ?? 0,
    totals,
    pots,
    investments: investments.map((i) => {
      // A closed one's principal is what went in up to the day it closed.
      const invested = i.status === 'closed' ? summarize(i, i.topUps, i.closed_at ?? today).invested : i.summary.invested;
      return {
      status: i.status,
      renewed: i.renewed === 1,
      invested,
      loss: i.status === 'closed' && i.received !== null ? Math.max(0, invested - i.received) : 0,
      fromSavings:
        (i.saving_tx_id ? i.amount : 0) + i.topUps.reduce((t, u) => t + (u.transaction_id ? u.amount : 0), 0),
      value: i.summary.value,
      fromHand: instalmentsFromHand(i, toISODate(new Date(i.created_at)), i.status === 'closed' ? (i.closed_at ?? today) : today),
      };
    }),
  });
  return { ...result, totals, opening };
}

/** Bank + wallet amount typed during setup, kept until the first salary plan is saved. */
const SETUP_BALANCE_KEY = 'device.setupBalance';

/** Records "money I have right now" during setup. */
export async function setSetupBalance(db: SQLiteDatabase, minor: number) {
  await setSetting(db, SETUP_BALANCE_KEY, JSON.stringify({ amount: Math.round(minor), date: toISODate(new Date()) }));
  const { inHandFromLogs } = await getNetWorth(db);
  await setOpeningBalance(db, openingFor(minor, inHandFromLogs));
}

/**
 * After planning salary during setup (or later for that same cycle): the balance typed
 * earlier already included that salary, so subtract `income` from `opening_balance` so it
 * isn't counted twice — while preserving any expenses/savings/adjustments logged in between.
 */
export async function reapplySetupBalance(
  db: SQLiteDatabase,
  income: number,
  cycle: { start: string; end: string },
  currentCycleStart: string = cycle.start
) {
  const raw = await getSetting(db, SETUP_BALANCE_KEY);
  if (raw === null) return;
  let setup: { amount: number; date: string };
  try {
    setup = JSON.parse(raw);
  } catch {
    setup = { amount: Number(raw), date: cycle.start };
  }
  // Only the salary of the cycle you set Vault up in is already inside that balance.
  const inSetupCycle = setup.date >= cycle.start && setup.date <= cycle.end;
  if (inSetupCycle) {
    const opening = await getOpeningBalance(db);
    await setOpeningBalance(db, (opening ?? 0) - income);
  }
  if (inSetupCycle || setup.date < currentCycleStart) {
    await db.runAsync('DELETE FROM settings WHERE key = ?', SETUP_BALANCE_KEY);
  }
}
