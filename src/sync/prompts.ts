import type { SQLiteDatabase } from 'expo-sqlite';

import { showAlert } from '@/components/alert';

import {
  deleteDriveBackup,
  disconnectGoogleDrive,
  pullFromDrive,
  resetDriveAsNew,
  type ConnectResult,
} from './sync';

export type TaskRunner = (task: () => Promise<void>, failTitle: string) => void;

export function formatSyncWhen(iso: string | null) {
  if (!iso) return 'Never';
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function confirmRestoreFromDrive({
  db,
  run,
  when,
  cancelConnect = false,
  onDone,
}: {
  db: SQLiteDatabase;
  run: TaskRunner;
  when?: string;
  cancelConnect?: boolean;
  onDone: () => void;
}) {
  const cancel = () => {
    if (cancelConnect) run(() => disconnectGoogleDrive(db), 'Error');
  };
  showAlert(
    'Restore from Google Drive?',
    `The Drive backup${when ? ` from ${formatSyncWhen(when)}` : ''} will replace everything on this device.`,
    [
      { text: 'Cancel', style: 'cancel', onPress: cancel },
      {
        text: 'Restore',
        style: 'destructive',
        onPress: () =>
          run(async () => {
            await pullFromDrive(db);
            onDone();
          }, 'Restore failed'),
      },
    ],
    { cancelable: !cancelConnect }
  );
}

export function confirmConnectAsNew({
  db,
  run,
  message,
  cancelConnect = false,
  onDone,
}: {
  db: SQLiteDatabase;
  run: TaskRunner;
  message: string;
  cancelConnect?: boolean;
  onDone: () => void;
}) {
  const cancel = () => {
    if (cancelConnect) run(() => disconnectGoogleDrive(db), 'Error');
  };
  showAlert(
    'Connect as new?',
    message,
    [
      { text: 'Cancel', style: 'cancel', onPress: cancel },
      {
        text: 'Delete old & connect',
        style: 'destructive',
        onPress: () =>
          run(async () => {
            await resetDriveAsNew(db);
            onDone();
          }, 'Sync failed'),
      },
    ],
    { cancelable: !cancelConnect }
  );
}

export function confirmDeleteDriveBackup({
  db,
  run,
  cancelConnect = false,
  onDone,
}: {
  db: SQLiteDatabase;
  run: TaskRunner;
  cancelConnect?: boolean;
  onDone?: () => void;
}) {
  const cancel = () => {
    if (cancelConnect) run(() => disconnectGoogleDrive(db), 'Error');
  };
  showAlert(
    'Delete Drive backup?',
    'This will permanently delete your Vault backup from Google Drive and disconnect your account. Data on this device will stay safe.',
    [
      { text: 'Cancel', style: 'cancel', onPress: cancel },
      {
        text: 'Delete backup',
        style: 'destructive',
        onPress: () =>
          run(async () => {
            await deleteDriveBackup(db, { disconnect: true });
            showAlert(
              'Drive backup deleted',
              'Your Vault backup has been removed from Google Drive and your account was disconnected.',
              [{ text: 'OK' }],
              { icon: 'check_circle', tone: 'success' }
            );
            onDone?.();
          }, 'Delete failed'),
      },
    ],
    { cancelable: !cancelConnect, icon: 'delete_forever', tone: 'danger' }
  );
}

export function promptDriveConnectResult({
  db,
  result,
  run,
  source,
  onRestored,
  onConnectedAsNew,
}: {
  db: SQLiteDatabase;
  result: ConnectResult;
  run: TaskRunner;
  source: 'settings' | 'onboarding';
  onRestored: () => void;
  onConnectedAsNew: () => void;
}) {
  if (result.status === 'cancelled') return;

  const cancel = () => run(() => disconnectGoogleDrive(db), 'Error');

  if (result.status === 'no-remote') {
    const title = source === 'onboarding' ? 'No backup found' : 'Connect as new backup?';
    const message =
      source === 'onboarding'
        ? 'This Google account has no Vault data yet. Connect it as a new backup and set up Vault?'
        : 'No Vault backup was found on this Google account. Upload this device’s data and turn on Google Drive sync?';
    const confirmLabel = source === 'onboarding' ? 'Connect as new' : 'Connect & upload';

    showAlert(
      title,
      message,
      [
        { text: 'Cancel', style: 'cancel', onPress: cancel },
        {
          text: confirmLabel,
          onPress: () =>
            run(async () => {
              await resetDriveAsNew(db);
              onConnectedAsNew();
            }, 'Could not connect'),
        },
      ],
      { cancelable: false, icon: 'cloud_sync', tone: 'brand' }
    );
    return;
  }

  const newMessage =
    source === 'onboarding'
      ? 'The old Vault data on Google Drive will be permanently deleted so you can start fresh with a new backup.'
      : 'The old Vault data on Google Drive will be permanently deleted and replaced with this device’s data.';

  showAlert(
    'Backup found on Google Drive',
    `This Google account already has Vault data from ${formatSyncWhen(result.remote.modifiedTime)}. How would you like to connect?`,
    [
      {
        text: 'Restore old data',
        onPress: () =>
          confirmRestoreFromDrive({
            db,
            run,
            when: result.remote.modifiedTime,
            cancelConnect: true,
            onDone: onRestored,
          }),
      },
      {
        text: 'Connect as new',
        onPress: () =>
          confirmConnectAsNew({
            db,
            run,
            message: newMessage,
            cancelConnect: true,
            onDone: onConnectedAsNew,
          }),
      },
      {
        text: 'Delete old Drive data',
        style: 'destructive',
        onPress: () => confirmDeleteDriveBackup({ db, run, cancelConnect: true }),
      },
      { text: 'Cancel', style: 'cancel', onPress: cancel },
    ],
    { cancelable: false, icon: 'cloud_sync', tone: 'brand' }
  );
}
