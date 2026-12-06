import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as SQLite from 'expo-sqlite';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { createBackup } from '@/backup/backup';
import { initAppLock, isLockEnabled, verifyWithPhoneLock } from '@/security/app-lock';
import { toISODate } from '@/lib/dates';

import { AppButton } from './button';

/**
 * Shown instead of the app when the database can't be opened or updated (storage full, damaged
 * file, a bad update). Nothing is deleted. "Save a backup" reads the data WITHOUT updating it, so
 * a newer / reinstalled Vault can restore it.
 */
export function DbRescue({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function saveBackup() {
    setBusy(true);
    setMessage(null);
    try {
      // The rescue screen must not get around the app lock.
      await initAppLock();
      if (isLockEnabled() && !(await verifyWithPhoneLock('Confirm it’s you to save a backup'))) return;

      const db = await SQLite.openDatabaseAsync('vault.db');
      const version = (await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version'))?.user_version ?? 0;
      let file: File;
      try {
        const backup = { ...(await createBackup(db)), schemaVersion: version }; // what's really in it
        file = new File(Paths.cache, `vault-rescue-${toISODate(new Date())}.json`);
        file.create({ overwrite: true });
        file.write(JSON.stringify(backup));
      } catch {
        // Too broken to read as a backup — hand over the raw database file instead.
        await db.execAsync('PRAGMA wal_checkpoint(FULL)').catch(() => {});
        file = new File(Paths.document, 'SQLite', 'vault.db');
      }
      await Sharing.shareAsync(file.uri, { dialogTitle: 'Save Vault backup' });
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView className="flex-1 bg-canvas dark:bg-neutral-950">
      <ScrollView contentContainerClassName="flex-grow justify-center gap-5 p-6">
        <Text className="text-5xl">🛟</Text>
        <View className="gap-2">
          <Text className="text-2xl font-bold text-ink dark:text-neutral-50">Vault couldn’t open your data</Text>
          <Text className="text-base leading-6 text-muted">
            Your entries are still safe on this phone. If your storage is full, free some space and tap Try again. You can also
            save a backup first.
          </Text>
        </View>
        <AppButton label="Try again" onPress={onRetry} />
        <AppButton variant="outlined" label="Save a backup" busy={busy} onPress={saveBackup} />
        {message && <Text className="text-sm text-expense">{message}</Text>}
        <Text className="text-xs leading-5 text-muted" selectable>
          Details: {error.message}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}
