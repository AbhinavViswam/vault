import type { SQLiteDatabase } from 'expo-sqlite';

import type { ChecklistState } from '@/domain/checklist';

import { getSetting, setSetting } from './repo';

const HIDDEN_KEY = 'checklistHidden';

const count = async (db: SQLiteDatabase, sql: string) =>
  ((await db.getFirstAsync<{ n: number }>(sql))?.n ?? 0) > 0;

/** What the "Getting started" card needs: which steps are done, and whether it was hidden. */
export async function loadChecklist(db: SQLiteDatabase): Promise<{ state: ChecklistState; hidden: boolean }> {
  const [plans, income, paySplit, spend, bills, pots, goals, reminders, lastSync, hidden] = await Promise.all([
    count(db, 'SELECT COUNT(*) AS n FROM budget_plans'),
    count(db, "SELECT COUNT(*) AS n FROM transactions WHERE type = 'income'"),
    getSetting(db, 'paySplit'),
    count(db, "SELECT COUNT(*) AS n FROM transactions WHERE type = 'expense'"),
    count(db, 'SELECT COUNT(*) AS n FROM bills WHERE active = 1'),
    count(db, 'SELECT COUNT(*) AS n FROM pots'),
    count(db, 'SELECT COUNT(*) AS n FROM goals WHERE archived = 0'),
    getSetting(db, 'reminder.checkin'),
    getSetting(db, 'sync.lastSyncAt'),
    getSetting(db, HIDDEN_KEY),
  ]);
  return {
    state: {
      paySetUp: plans || income || paySplit !== null,
      loggedSpend: spend,
      hasBills: bills,
      hasAccountOrGoal: pots || goals,
      remindersOn: reminders === '1',
      backedUp: lastSync !== null,
    },
    hidden: hidden === '1',
  };
}

export function hideChecklist(db: SQLiteDatabase) {
  return setSetting(db, HIDDEN_KEY, '1');
}

/** First day anything was logged, or null. Charts wait for a week of data. */
export async function getFirstLogDate(db: SQLiteDatabase) {
  const row = await db.getFirstAsync<{ d: string | null }>(
    'SELECT MIN(d) AS d FROM (SELECT MIN(date) AS d FROM transactions UNION ALL SELECT MIN(date) FROM checkins)'
  );
  return row?.d ?? null;
}
