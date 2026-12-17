import { useSQLiteContext } from 'expo-sqlite';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { clearExportCopies } from '@/backup/backup';
import { refreshViews, subscribeDataChanges } from '@/db/store';
import { registerBackgroundRefresh } from '@/notifications/background';
import { sendInstantAlerts, syncReminders, useNotificationRouting } from '@/notifications/reminders';

import { autoSync, initSync } from './sync';

const DEBOUNCE_MS = 15_000;
const DUE_CHECK_MS = 10 * 60_000;

/** Headless component: restores the Google session, keeps Drive up to date, re-syncs reminders. */
export function SyncManager() {
  const db = useSQLiteContext();
  useNotificationRouting();

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const flush = () => {
      clearTimeout(timer);
      autoSync(db).catch(() => {});
    };

    initSync(db)
      .then(flush)
      .catch(() => {});
    // Re-apply reminder schedules on launch (e.g. after a restore or reinstall).
    syncReminders(db).catch(() => {});
    registerBackgroundRefresh();
    clearExportCopies(); // leftover shared backup files from last time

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
    // A new day while Vault is open: today's budget, interest, "days left" all move on.
    let midnightTimer: ReturnType<typeof setTimeout> | undefined;
    const scheduleMidnight = () => {
      clearTimeout(midnightTimer);
      const now = new Date();
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
      midnightTimer = setTimeout(() => {
        refreshViews();
        syncReminders(db).catch(() => {});
        scheduleMidnight();
      }, next.getTime() - now.getTime());
    };
    scheduleMidnight();

    // "Every hour" / "Once a day": edits made before the gap is up wait for this check
    // (autoSync returns early when not due, or when nothing changed).
    const dueCheck = setInterval(flush, DUE_CHECK_MS);

    // …and right away when the app is backgrounded.
    const appState = AppState.addEventListener('change', (s) => {
      if (s === 'background') flush();
      if (s === 'active') {
        // Coming back: show numbers for *now* (interest, budget, a new day), and re-plan
        // reminders (pushes the "missed you" nudge 3 days out).
        refreshViews();
        scheduleMidnight();
        syncReminders(db).catch(() => {});
        flush(); // a sync that came due while the app was away
      }
    });

    return () => {
      clearTimeout(timer);
      clearTimeout(reminderTimer);
      clearTimeout(midnightTimer);
      clearInterval(dueCheck);
      unsubscribe();
      appState.remove();
    };
  }, [db]);

  return null;
}
