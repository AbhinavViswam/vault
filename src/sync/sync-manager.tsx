import { useSQLiteContext } from 'expo-sqlite';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { subscribeDataChanges } from '@/db/store';
import { syncReminders, useNotificationRouting } from '@/notifications/reminders';

import { autoSync, initSync } from './sync';

const DEBOUNCE_MS = 15_000;

/** Headless component: restores the Google session, keeps Drive up to date, re-syncs reminders. */
export function SyncManager() {
  const db = useSQLiteContext();
  useNotificationRouting();

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const flush = () => {
      clearTimeout(timer);
      autoSync(db);
    };

    initSync(db).then(flush);
    // Re-apply reminder schedules on launch (e.g. after a restore or reinstall).
    syncReminders(db).catch(() => {});

    // Upload shortly after edits settle…
    let reminderTimer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = subscribeDataChanges(() => {
      clearTimeout(timer);
      timer = setTimeout(flush, DEBOUNCE_MS);
      // Bills added/paid change which reminders should exist.
      clearTimeout(reminderTimer);
      reminderTimer = setTimeout(() => syncReminders(db).catch(() => {}), 2_000);
    });
    // …and right away when the app is backgrounded.
    const appState = AppState.addEventListener('change', (s) => {
      if (s === 'background') flush();
    });

    return () => {
      clearTimeout(timer);
      clearTimeout(reminderTimer);
      unsubscribe();
      appState.remove();
    };
  }, [db]);

  return null;
}
