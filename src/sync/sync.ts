import type { SQLiteDatabase } from 'expo-sqlite';
import { useSyncExternalStore } from 'react';

import { backupFingerprint, createBackup, parseBackup, restoreBackup, type VaultBackup } from '@/backup/backup';
import { getSetting, setSetting } from '@/db/repo';
import { notifyDataChanged } from '@/db/store';

import { deleteBackupFiles, downloadBackupFile, findBackupFile, uploadBackupFile, type RemoteFile } from './drive';
import { isGoogleSignInAvailable, restoreGoogleSession, signInWithGoogle, signOutOfGoogle, type GoogleUser } from './google-auth';

/**
 * Google Drive sync: one JSON snapshot in the hidden appDataFolder.
 *
 * Safety rules:
 * - A device only auto-uploads after it has synced once (connected or restored), so a
 *   fresh install can never overwrite a good Drive backup with empty data.
 * - Before uploading we check the Drive file is the one we last saw. If another device
 *   changed it, we stop and flag a conflict for the user to resolve.
 * - Uploads are skipped when the data fingerprint hasn't changed.
 */

// Device-local settings (prefix `sync.` — excluded from backups).
const K = {
  autoSync: 'sync.autoSync',
  frequency: 'sync.frequency',
  lastSyncAt: 'sync.lastSyncAt',
  remoteModifiedTime: 'sync.remoteModifiedTime',
  lastHash: 'sync.lastHash',
  conflict: 'sync.conflict',
} as const;

/** How often auto-sync uploads: soon after every change, or at most once an hour / a day. */
export type SyncFrequency = 'change' | 'hourly' | 'daily';
const FREQUENCIES: SyncFrequency[] = ['change', 'hourly', 'daily'];
const MIN_GAP_MS: Record<SyncFrequency, number> = { change: 0, hourly: 3_600_000, daily: 86_400_000 };

export type SyncState = {
  /** Native Google Sign-In is present (false in Expo Go). */
  available: boolean;
  /** Initial session restore finished. */
  ready: boolean;
  user: GoogleUser | null;
  busy: boolean;
  autoSync: boolean;
  frequency: SyncFrequency;
  lastSyncAt: string | null;
  /** Drive was changed (or deleted) by another device since our last sync — auto-sync pauses. */
  conflict: boolean;
  /** The conflict is that the Drive backup was deleted (e.g. on purpose, from another phone). */
  remoteDeleted: boolean;
  error: string | null;
};

let state: SyncState = {
  available: isGoogleSignInAvailable(),
  ready: false,
  user: null,
  busy: false,
  autoSync: true,
  frequency: 'change',
  lastSyncAt: null,
  conflict: false,
  remoteDeleted: false,
  error: null,
};
const listeners = new Set<() => void>();

function update(patch: Partial<SyncState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function getSyncState() {
  return state;
}

export function useSyncState() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => state,
  );
}

// Serialize all Drive operations so they never overlap.
let queue: Promise<unknown> = Promise.resolve();
function exclusive<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    update({ busy: true });
    try {
      return await task();
    } finally {
      update({ busy: false });
    }
  });
  queue = run.catch(() => {});
  return run;
}

async function recordSync(db: SQLiteDatabase, remote: RemoteFile, backup: VaultBackup) {
  const now = new Date().toISOString();
  await setSetting(db, K.lastSyncAt, now);
  await setSetting(db, K.remoteModifiedTime, remote.modifiedTime);
  await setSetting(db, K.lastHash, backupFingerprint(backup));
  await setSetting(db, K.conflict, '0');
  update({ lastSyncAt: now, conflict: false, remoteDeleted: false, error: null });
}

/** Loads persisted sync settings and restores the Google session. Call once on startup. */
export async function initSync(db: SQLiteDatabase) {
  const [autoSync, frequency, lastSyncAt, conflict] = await Promise.all([
    getSetting(db, K.autoSync),
    getSetting(db, K.frequency),
    getSetting(db, K.lastSyncAt),
    getSetting(db, K.conflict),
  ]);
  update({
    autoSync: autoSync !== '0',
    frequency: FREQUENCIES.includes(frequency as SyncFrequency) ? (frequency as SyncFrequency) : 'change',
    lastSyncAt,
    conflict: conflict === '1' || conflict === 'deleted',
    remoteDeleted: conflict === 'deleted',
  });
  const user = await restoreGoogleSession();
  update({ user, ready: true });
}

export type ConnectResult =
  | { status: 'cancelled' }
  /** No backup exists in Drive yet — the UI must confirm uploading this device's data. */
  | { status: 'no-remote' }
  /** Drive already has a backup — the UI must ask whether to restore it, replace it, or delete it. */
  | { status: 'remote-exists'; remote: RemoteFile };

async function clearSyncKeys(db: SQLiteDatabase) {
  await db.runAsync('DELETE FROM settings WHERE key IN (?, ?, ?, ?)', [
    K.lastSyncAt,
    K.remoteModifiedTime,
    K.lastHash,
    K.conflict,
  ]);
}

export function connectGoogleDrive(_db: SQLiteDatabase): Promise<ConnectResult> {
  return exclusive(async () => {
    const user = await signInWithGoogle();
    if (!user) return { status: 'cancelled' } as const;
    try {
      const remote = await findBackupFile();
      update({ user, error: null });
      if (remote) return { status: 'remote-exists', remote } as const;
      return { status: 'no-remote' } as const;
    } catch (e) {
      await signOutOfGoogle().catch(() => {});
      update({ user: null, lastSyncAt: null, conflict: false, remoteDeleted: false });
      throw e;
    }
  });
}

/** Deletes any existing Drive backup files and uploads this device's data as a fresh baseline. */
export function resetDriveAsNew(db: SQLiteDatabase) {
  return exclusive(async () => {
    await deleteBackupFiles();
    const backup = await createBackup(db);
    const uploaded = await uploadBackupFile(JSON.stringify(backup));
    await recordSync(db, uploaded, backup);
  });
}

/**
 * Permanently deletes Vault's backup from Google Drive and clears sync state.
 * Optionally signs out (`disconnect = true`, default) so auto-sync will not re-upload.
 */
export function deleteDriveBackup(db: SQLiteDatabase, { disconnect = true } = {}) {
  return exclusive(async () => {
    await deleteBackupFiles();
    await clearSyncKeys(db);
    if (disconnect) {
      await signOutOfGoogle();
      update({ user: null, lastSyncAt: null, conflict: false, remoteDeleted: false, error: null });
    } else {
      update({ lastSyncAt: null, conflict: false, remoteDeleted: false, error: null });
    }
  });
}

/**
 * Uploads local data to Drive. Without `force`, refuses (and flags a conflict) if
 * another device has updated the Drive copy since this device last synced.
 */
export function pushToDrive(db: SQLiteDatabase, { force = false } = {}) {
  return exclusive(async (): Promise<'uploaded' | 'conflict' | 'deleted'> => {
    const backup = await createBackup(db);
    const remote = await findBackupFile();
    const knownRemote = await getSetting(db, K.remoteModifiedTime);
    // We synced before, but the Drive copy is gone — someone deleted it (maybe on purpose from
    // another phone). Don't quietly re-create it; ask.
    if (!force && !remote && knownRemote) {
      await setSetting(db, K.conflict, 'deleted');
      update({ conflict: true, remoteDeleted: true });
      return 'deleted';
    }
    if (!force && remote && remote.modifiedTime !== knownRemote) {
      await setSetting(db, K.conflict, '1');
      update({ conflict: true });
      return 'conflict';
    }
    if (force && remote) {
      // Never overwrite a backup made by a newer Vault with this (older) app's data.
      const text = await downloadBackupFile(remote.id);
      let remoteVersion: unknown = null;
      try {
        remoteVersion = (JSON.parse(text) as { schemaVersion?: unknown }).schemaVersion;
      } catch {
        // Unreadable Drive copy — replacing it is fine.
      }
      if (typeof remoteVersion === 'number' && remoteVersion > backup.schemaVersion) {
        throw new Error('The Drive backup is from a newer version of Vault. Update the app first.');
      }
    }
    const uploaded = await uploadBackupFile(JSON.stringify(backup), remote?.id);
    await recordSync(db, uploaded, backup);
    return 'uploaded';
  });
}

/** Replaces local data with the Drive copy. */
export function pullFromDrive(db: SQLiteDatabase) {
  return exclusive(async () => {
    const remote = await findBackupFile();
    if (!remote) throw new Error('There is no Vault backup in this Google Drive yet.');
    const backup = parseBackup(await downloadBackupFile(remote.id));
    await restoreBackup(db, backup);
    // Fingerprint what is now stored locally so the next auto-sync sees "no changes".
    await recordSync(db, remote, await createBackup(db));
    notifyDataChanged();
    return backup;
  });
}

/** True when the chosen frequency allows another upload now. */
export function isSyncDue(s: Pick<SyncState, 'frequency' | 'lastSyncAt'>, now = new Date()) {
  if (!s.lastSyncAt) return false;
  return now.getTime() - new Date(s.lastSyncAt).getTime() >= MIN_GAP_MS[s.frequency];
}

const BUSY_RETRY_MS = 30_000;
let retryTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Background sync: uploads only if signed in, enabled, set up, conflict-free, due (per the
 * chosen frequency) and changed. If Drive is busy right now, tries once more a little later.
 */
export async function autoSync(db: SQLiteDatabase) {
  if (!state.user || !state.autoSync || !state.lastSyncAt || state.conflict) return;
  if (!isSyncDue(state)) return;
  if (state.busy) {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      autoSync(db).catch(() => {});
    }, BUSY_RETRY_MS);
    return;
  }
  // Runs in the background — never let an error escape as an unhandled rejection.
  try {
    const backup = await createBackup(db);
    if (backupFingerprint(backup) === (await getSetting(db, K.lastHash))) return;
    await pushToDrive(db);
  } catch (e) {
    update({ error: e instanceof Error ? e.message : String(e) });
  }
}

export async function setAutoSync(db: SQLiteDatabase, enabled: boolean) {
  await setSetting(db, K.autoSync, enabled ? '1' : '0');
  update({ autoSync: enabled });
}

export async function setSyncFrequency(db: SQLiteDatabase, frequency: SyncFrequency) {
  await setSetting(db, K.frequency, frequency);
  update({ frequency });
}

export function disconnectGoogleDrive(db: SQLiteDatabase) {
  return exclusive(async () => {
    await signOutOfGoogle();
    await clearSyncKeys(db);
    update({ user: null, lastSyncAt: null, conflict: false, remoteDeleted: false, error: null });
  });
}
