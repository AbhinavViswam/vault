import { useSQLiteContext } from 'expo-sqlite';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { subscribeDataChanges } from '@/db/store';
import { registerBackgroundRefresh } from '@/notifications/background';
import { sendInstantAlerts, syncReminders, useNotificationRouting } from '@/notifications/reminders';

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
    registerBackgroundRefresh();

    // Upload shortly after edits settle…
    let reminderTimer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = subscribeDataChanges(() => {
      clearTimeout(timer);
      timer = setTimeout(flush, DEBOUNCE_MS);
      // Bills added/paid change which reminders should exist.
      clearTimeout(reminderTimer);
      reminderTimer = setTimeout(() => {
        // Alerts about what was just logged, then re-plan with fresh numbers.
        sendInstantAlerts(db)
          .catch(() => {})
          .finally(() => syncReminders(db).catch(() => {}));
      }, 2_000);
    });
    // …and right away when the app is backgrounded.
    const appState = AppState.addEventListener('change', (s) => {
      if (s === 'background') flush();
      // Coming back: re-plan (pushes the "missed you" nudge 3 days out, refreshes today's numbers).
      if (s === 'active') syncReminders(db).catch(() => {});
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
