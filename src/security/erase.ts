import * as Notifications from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';

import { migrateDbIfNeeded } from '@/db/schema';
import { notifyDataChanged } from '@/db/store';
import { disconnectGoogleDrive, getSyncState, pushToDrive } from '@/sync/sync';

import { turnOffLock } from './app-lock';

/** Whether this phone can back up to Drive before erasing. */
export function canBackUpBeforeErase() {
  const s = getSyncState();
  return Boolean(s.user && s.lastSyncAt && !s.conflict);
}

/**
 * Last resort for a forgotten PIN: (optionally) backs up to Google Drive, signs out of
 * Google, then wipes every table and starts fresh. The Drive copy can be restored later
 * by connecting the same Google account.
 */
export async function eraseThisPhone(db: SQLiteDatabase) {
  if (canBackUpBeforeErase()) {
    try {
      await pushToDrive(db);
    } catch {
      // Offline etc. — the last auto-sync copy is still on Drive.
    }
  }
  if (getSyncState().user) await disconnectGoogleDrive(db).catch(() => {});
  await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});

  const tables = await db.getAllAsync<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
  );
  await db.execAsync('PRAGMA foreign_keys = OFF');
  for (const t of tables) await db.execAsync(`DROP TABLE IF EXISTS "${t.name.replace(/"/g, '""')}"`);
  await db.execAsync('PRAGMA user_version = 0');
  await migrateDbIfNeeded(db);

  await turnOffLock();
  notifyDataChanged();
}
