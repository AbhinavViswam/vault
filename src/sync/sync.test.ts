import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import type { SQLiteDatabase } from 'expo-sqlite';

import { getSetting, setSetting } from '@/db/repo';
import { migrateDbIfNeeded } from '@/db/schema';
import { clearAlerts, dismissCurrentAlert, getCurrentAlert } from '@/domain/alert';

import * as drive from './drive';
import * as auth from './google-auth';
import { confirmDeleteDriveBackup, promptDriveConnectResult } from './prompts';
import {
  autoSync,
  connectGoogleDrive,
  deleteDriveBackup,
  disconnectGoogleDrive,
  getSyncState,
  isSyncDue,
  resetDriveAsNew,
  setSyncFrequency,
} from './sync';

jest.mock('expo-sqlite', () => ({
  useSQLiteContext: jest.fn(),
}));

jest.mock('expo-file-system', () => ({
  File: jest.fn(),
  Paths: { cache: '' },
}));

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(),
}));

jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(),
  shareAsync: jest.fn(),
}));

jest.mock('@/components/alert', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { enqueueAlert } = require('@/domain/alert') as typeof import('@/domain/alert');
  return { showAlert: enqueueAlert };
});

jest.mock('./drive', () => ({
  findBackupFile: jest.fn(),
  downloadBackupFile: jest.fn(),
  uploadBackupFile: jest.fn(),
  deleteBackupFiles: jest.fn(),
}));

jest.mock('./google-auth', () => ({
  isGoogleSignInAvailable: jest.fn(() => true),
  restoreGoogleSession: jest.fn(async () => null),
  signInWithGoogle: jest.fn(),
  signOutOfGoogle: jest.fn(async () => {}),
  getAccessToken: jest.fn(async () => 'token'),
  invalidateAccessToken: jest.fn(async () => {}),
}));

type SqliteModule = {
  DatabaseSync: new (path: string) => {
    exec: (sql: string) => void;
    prepare: (sql: string) => {
      run: (...params: unknown[]) => { lastInsertRowid: number | bigint; changes: number | bigint };
      get: (...params: unknown[]) => unknown;
      all: (...params: unknown[]) => unknown[];
    };
    close: () => void;
  };
};

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require('node:sqlite') as SqliteModule;

function flattenParams(params: unknown[]) {
  return params.length === 1 && Array.isArray(params[0]) ? params[0] : params;
}

async function createTestDb() {
  const raw = new DatabaseSync(':memory:');
  let txDepth = 0;

  const db = {
    async execAsync(sql: string) {
      raw.exec(sql);
    },
    async runAsync(sql: string, ...params: unknown[]) {
      const res = raw.prepare(sql).run(...flattenParams(params));
      return {
        lastInsertRowId: Number(res.lastInsertRowid),
        changes: Number(res.changes),
      };
    },
    async getFirstAsync<T>(sql: string, ...params: unknown[]): Promise<T | null> {
      return (raw.prepare(sql).get(...flattenParams(params)) as T | undefined) ?? null;
    },
    async getAllAsync<T>(sql: string, ...params: unknown[]): Promise<T[]> {
      return raw.prepare(sql).all(...flattenParams(params)) as T[];
    },
    async withTransactionAsync(task: () => Promise<void>) {
      const top = txDepth === 0;
      txDepth += 1;
      if (top) raw.exec('BEGIN');
      try {
        await task();
        if (top) raw.exec('COMMIT');
      } catch (e) {
        if (top) raw.exec('ROLLBACK');
        throw e;
      } finally {
        txDepth -= 1;
      }
    },
    async withExclusiveTransactionAsync(task: (tx: SQLiteDatabase) => Promise<void>) {
      const top = txDepth === 0;
      txDepth += 1;
      if (top) raw.exec('BEGIN IMMEDIATE');
      try {
        await task(db);
        if (top) raw.exec('COMMIT');
      } catch (e) {
        if (top) raw.exec('ROLLBACK');
        throw e;
      } finally {
        txDepth -= 1;
      }
    },
    close() {
      raw.close();
    },
  } as unknown as SQLiteDatabase & { close: () => void };

  await migrateDbIfNeeded(db);
  return db;
}

const mockUser = { email: 'user@example.com', name: 'Test User' };
const mockRemote = { id: 'file-1', modifiedTime: '2026-12-01T10:00:00.000Z', size: '123' };

const mockedDrive = jest.mocked(drive);
const mockedAuth = jest.mocked(auth);

const flushPromises = () => new Promise((r) => setTimeout(r, 0));

let db: SQLiteDatabase & { close: () => void };

beforeEach(async () => {
  jest.clearAllMocks();
  clearAlerts();
  db = await createTestDb();
  mockedAuth.signOutOfGoogle.mockResolvedValue();
  await disconnectGoogleDrive(db);
  jest.clearAllMocks();
  mockedAuth.signInWithGoogle.mockResolvedValue(mockUser);
  mockedAuth.signOutOfGoogle.mockResolvedValue();
  mockedDrive.findBackupFile.mockResolvedValue(null);
  mockedDrive.deleteBackupFiles.mockResolvedValue(1);
  mockedDrive.uploadBackupFile.mockResolvedValue({
    id: 'file-new',
    modifiedTime: '2026-12-03T12:00:00.000Z',
    size: '200',
  });
});

describe('Google Drive sync & deletion', () => {
  test('connectGoogleDrive returns no-remote without auto-uploading', async () => {
    const res = await connectGoogleDrive(db);
    expect(res).toEqual({ status: 'no-remote' });
    expect(mockedDrive.uploadBackupFile).not.toHaveBeenCalled();
    expect(getSyncState().user).toEqual(mockUser);
    expect(getSyncState().lastSyncAt).toBeNull();
  });

  test('connectGoogleDrive returns remote-exists when old Drive backup exists', async () => {
    mockedDrive.findBackupFile.mockResolvedValueOnce(mockRemote);
    const res = await connectGoogleDrive(db);
    expect(res).toEqual({ status: 'remote-exists', remote: mockRemote });
    expect(mockedDrive.uploadBackupFile).not.toHaveBeenCalled();
  });

  test('connectGoogleDrive signs out cleanly if checking Drive fails', async () => {
    mockedDrive.findBackupFile.mockRejectedValueOnce(new Error('Network error'));
    await expect(connectGoogleDrive(db)).rejects.toThrow('Network error');
    expect(mockedAuth.signOutOfGoogle).toHaveBeenCalled();
    expect(getSyncState().user).toBeNull();
  });

  test('resetDriveAsNew deletes existing Drive files and uploads fresh backup', async () => {
    await connectGoogleDrive(db);
    await resetDriveAsNew(db);

    expect(mockedDrive.deleteBackupFiles).toHaveBeenCalledTimes(1);
    expect(mockedDrive.uploadBackupFile).toHaveBeenCalledTimes(1);
    expect(await getSetting(db, 'sync.remoteModifiedTime')).toBe('2026-12-03T12:00:00.000Z');
    expect(getSyncState().lastSyncAt).not.toBeNull();
  });

  test('deleteDriveBackup removes Drive files, clears sync keys, disconnects, and prevents autoSync re-upload', async () => {
    await connectGoogleDrive(db);
    await resetDriveAsNew(db);
    mockedDrive.uploadBackupFile.mockClear();

    await deleteDriveBackup(db, { disconnect: true });

    expect(mockedDrive.deleteBackupFiles).toHaveBeenCalledTimes(2);
    expect(mockedAuth.signOutOfGoogle).toHaveBeenCalled();
    expect(getSyncState().user).toBeNull();
    expect(getSyncState().lastSyncAt).toBeNull();
    expect(await getSetting(db, 'sync.lastSyncAt')).toBeNull();
    expect(await getSetting(db, 'sync.remoteModifiedTime')).toBeNull();
    expect(await getSetting(db, 'sync.lastHash')).toBeNull();

    await autoSync(db);
    expect(mockedDrive.uploadBackupFile).not.toHaveBeenCalled();
  });

  test('deleteDriveBackup with disconnect=false still prevents autoSync re-upload', async () => {
    await connectGoogleDrive(db);
    await resetDriveAsNew(db);
    mockedDrive.uploadBackupFile.mockClear();

    await deleteDriveBackup(db, { disconnect: false });

    expect(mockedAuth.signOutOfGoogle).not.toHaveBeenCalled();
    expect(getSyncState().user).toEqual(mockUser);
    expect(getSyncState().lastSyncAt).toBeNull();

    await autoSync(db);
    expect(mockedDrive.uploadBackupFile).not.toHaveBeenCalled();
  });
});

describe('Sync frequency', () => {
  const uploaded = { id: 'file-new', modifiedTime: '2026-12-03T12:00:00.000Z', size: '200' };

  async function syncedWithLocalChange() {
    await connectGoogleDrive(db);
    await resetDriveAsNew(db);
    mockedDrive.findBackupFile.mockResolvedValue(uploaded);
    mockedDrive.uploadBackupFile.mockClear();
    await setSetting(db, 'currency', 'USD'); // something that is part of the backup
  }

  test('isSyncDue follows the chosen gap', () => {
    const now = new Date('2026-12-10T12:00:00.000Z');
    const at = (iso: string) => ({ lastSyncAt: iso });
    expect(isSyncDue({ frequency: 'change', ...at('2026-12-10T11:59:59.000Z') }, now)).toBe(true);
    expect(isSyncDue({ frequency: 'hourly', ...at('2026-12-10T11:30:00.000Z') }, now)).toBe(false);
    expect(isSyncDue({ frequency: 'hourly', ...at('2026-12-10T11:00:00.000Z') }, now)).toBe(true);
    expect(isSyncDue({ frequency: 'daily', ...at('2026-12-10T00:00:00.000Z') }, now)).toBe(false);
    expect(isSyncDue({ frequency: 'daily', ...at('2026-12-09T12:00:00.000Z') }, now)).toBe(true);
    expect(isSyncDue({ frequency: 'change', lastSyncAt: null }, now)).toBe(false);
  });

  test('"After every change" uploads a local change', async () => {
    await syncedWithLocalChange();
    await setSyncFrequency(db, 'change');
    await autoSync(db);
    expect(mockedDrive.uploadBackupFile).toHaveBeenCalledTimes(1);
  });

  test('"Once a day" waits until a day has passed since the last sync', async () => {
    await syncedWithLocalChange();
    await setSyncFrequency(db, 'daily');
    expect(await getSetting(db, 'sync.frequency')).toBe('daily');

    await autoSync(db); // synced just now → not due
    expect(mockedDrive.uploadBackupFile).not.toHaveBeenCalled();

    const later = new Date(Date.now() + 25 * 3_600_000);
    jest.useFakeTimers({ now: later, doNotFake: ['setTimeout', 'setImmediate', 'nextTick'] });
    try {
      await autoSync(db);
    } finally {
      jest.useRealTimers();
    }
    expect(mockedDrive.uploadBackupFile).toHaveBeenCalledTimes(1);
    await setSyncFrequency(db, 'change');
  });
});

describe('Google Drive confirmation prompts', () => {
  function runNow(task: () => Promise<void>) {
    void task();
  }

  test('no-remote asks confirmation before uploading and disconnects on cancel', async () => {
    await connectGoogleDrive(db);
    const onConnectedAsNew = jest.fn();

    promptDriveConnectResult({
      db,
      result: { status: 'no-remote' },
      run: runNow,
      source: 'settings',
      onRestored: jest.fn(),
      onConnectedAsNew,
    });

    const alert = getCurrentAlert();
    expect(alert?.title).toBe('Connect as new backup?');
    expect(alert?.cancelable).toBe(false);

    alert?.buttons.find((b) => b.style === 'cancel')?.onPress?.();
    await flushPromises();

    expect(mockedAuth.signOutOfGoogle).toHaveBeenCalled();
    expect(mockedDrive.uploadBackupFile).not.toHaveBeenCalled();
    expect(onConnectedAsNew).not.toHaveBeenCalled();
  });

  test('remote-exists lets user choose Connect as new and asks confirmation before replacing Drive', async () => {
    await connectGoogleDrive(db);
    const onConnectedAsNew = jest.fn();

    promptDriveConnectResult({
      db,
      result: { status: 'remote-exists', remote: mockRemote },
      run: runNow,
      source: 'settings',
      onRestored: jest.fn(),
      onConnectedAsNew,
    });

    const choice = getCurrentAlert();
    expect(choice?.title).toBe('Backup found on Google Drive');
    expect(choice?.buttons.map((b) => b.text)).toEqual([
      'Restore old data',
      'Connect as new',
      'Delete old Drive data',
      'Cancel',
    ]);

    dismissCurrentAlert();
    choice?.buttons.find((b) => b.text === 'Connect as new')?.onPress?.();

    const confirm = getCurrentAlert();
    expect(confirm?.title).toBe('Connect as new?');
    expect(mockedDrive.deleteBackupFiles).not.toHaveBeenCalled();

    dismissCurrentAlert();
    confirm?.buttons.find((b) => b.text === 'Delete old & connect')?.onPress?.();
    await flushPromises();

    expect(mockedDrive.deleteBackupFiles).toHaveBeenCalledTimes(1);
    expect(mockedDrive.uploadBackupFile).toHaveBeenCalledTimes(1);
    expect(onConnectedAsNew).toHaveBeenCalledTimes(1);
  });

  test('confirmDeleteDriveBackup deletes Drive backup and disconnects only after confirmation', async () => {
    await connectGoogleDrive(db);
    await resetDriveAsNew(db);
    mockedDrive.deleteBackupFiles.mockClear();

    confirmDeleteDriveBackup({ db, run: runNow });

    const confirm = getCurrentAlert();
    expect(confirm?.title).toBe('Delete Drive backup?');
    expect(mockedDrive.deleteBackupFiles).not.toHaveBeenCalled();

    dismissCurrentAlert();
    confirm?.buttons.find((b) => b.text === 'Delete backup')?.onPress?.();
    await flushPromises();

    expect(mockedDrive.deleteBackupFiles).toHaveBeenCalledTimes(1);
    expect(mockedAuth.signOutOfGoogle).toHaveBeenCalled();
    expect(getCurrentAlert()?.title).toBe('Drive backup deleted');
  });
});
