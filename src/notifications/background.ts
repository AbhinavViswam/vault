import * as BackgroundTask from 'expo-background-task';
import * as SQLite from 'expo-sqlite';
import * as TaskManager from 'expo-task-manager';

import { migrateDbIfNeeded } from '@/db/schema';
import { autoSync, getSyncState, initSync } from '@/sync/sync';

import { sendInstantAlerts, syncReminders } from './reminders';

/**
 * Every few hours Android wakes Vault briefly so notifications are planned from fresh
 * numbers even if the app isn't opened, and any unsynced changes go up to Google Drive. (Xiaomi & co. need "Autostart" allowed.)
 */
const TASK = 'vault-refresh-notifications';

/** Upload to Drive while Vault is closed (same rules as in-app auto-sync). Never fails the task. */
async function backgroundDriveSync(db: SQLite.SQLiteDatabase) {
  try {
    // Started headless: load sync settings + restore the Google session silently first.
    if (!getSyncState().ready) await initSync(db);
    await autoSync(db);
  } catch {
    // No network / signed out — the next run or app open will try again.
  }
}

// Must be defined at module scope so it exists when Android starts the app headless.
TaskManager.defineTask(TASK, async () => {
  try {
    const db = await SQLite.openDatabaseAsync('vault.db');
    // After an app update this can run before the app is opened — bring the DB up to date first.
    await migrateDbIfNeeded(db);
    await sendInstantAlerts(db);
    await syncReminders(db);
    await backgroundDriveSync(db);
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

/** Registers the refresh (minutes between runs; Android decides the exact time). */
export async function registerBackgroundRefresh() {
  try {
    if (await TaskManager.isTaskRegisteredAsync(TASK)) return;
    await BackgroundTask.registerTaskAsync(TASK, { minimumInterval: 180 });
  } catch {
    // Not available (e.g. Expo Go) — in-app re-planning still works.
  }
}
