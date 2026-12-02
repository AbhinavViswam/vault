import type { SQLiteDatabase } from 'expo-sqlite';

import type { Goal } from './types';

export type GoalWithSaved = Goal & { saved: number };

export type GoalInput = { name: string; target: number; target_date: string | null; emoji: string };

const SELECT = `
  SELECT g.*, COALESCE(SUM(t.amount), 0) AS saved
  FROM goals g LEFT JOIN transactions t ON t.goal_id = g.id AND t.type = 'saving'
`;

export function listGoals(db: SQLiteDatabase) {
  return db.getAllAsync<GoalWithSaved>(`${SELECT} WHERE g.archived = 0 GROUP BY g.id ORDER BY g.created_at`);
}

export function getGoal(db: SQLiteDatabase, id: number) {
  return db.getFirstAsync<GoalWithSaved>(`${SELECT} WHERE g.id = ? GROUP BY g.id`, id);
}

export async function saveGoal(db: SQLiteDatabase, input: GoalInput, id?: number) {
  if (id) {
    await db.runAsync(
      'UPDATE goals SET name = ?, target = ?, target_date = ?, emoji = ? WHERE id = ?',
      input.name,
      input.target,
      input.target_date,
      input.emoji,
      id
    );
    return id;
  }
  const r = await db.runAsync(
    'INSERT INTO goals (name, target, target_date, emoji) VALUES (?, ?, ?, ?)',
    input.name,
    input.target,
    input.target_date,
    input.emoji
  );
  return r.lastInsertRowId;
}

/** Hides a goal. Its savings stay in your history and totals. */
export async function archiveGoal(db: SQLiteDatabase, id: number) {
  await db.runAsync('UPDATE goals SET archived = 1 WHERE id = ?', id);
}
