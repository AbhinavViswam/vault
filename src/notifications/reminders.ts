import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';

import { router, type Href } from 'expo-router';
import { useEffect } from 'react';

import { listBillOccurrences } from '@/db/bills-repo';
import { listInvestments } from '@/db/investments-repo';
import { getSetting, setSetting } from '@/db/repo';
import { formatMoney } from '@/lib/money';

/** Local notifications only — scheduled on the phone, no push server. */

const CHANNEL_ID = 'reminders';
const CHECKIN_ID = 'nightly-checkin';
const WEEKLY_ID = 'weekly-review';
const BILL_PREFIX = 'bill-';
const MATURITY_PREFIX = 'maturity-';
/** Bill reminders fire at this time of day. */
const BILL_HOUR = 10;
export const DEFAULT_CHECKIN_TIME = '21:00';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

export type ReminderSettings = { enabled: boolean; time: string; bills: boolean; weekly: boolean };

export async function getReminderSettings(db: SQLiteDatabase): Promise<ReminderSettings> {
  const [enabled, time, bills, weekly] = await Promise.all([
    getSetting(db, 'reminder.checkin'),
    getSetting(db, 'reminder.checkinTime'),
    getSetting(db, 'reminder.bills'),
    getSetting(db, 'reminder.weekly'),
  ]);
  return {
    enabled: enabled === '1',
    time: time && /^\d{2}:\d{2}$/.test(time) ? time : DEFAULT_CHECKIN_TIME,
    // Bill and weekly reminders are on by default once notifications are allowed.
    bills: bills !== '0',
    weekly: weekly !== '0',
  };
}

export function parseTime(time: string) {
  const [hour, minute] = time.split(':').map(Number);
  return { hour, minute };
}

export function formatTime(time: string) {
  const { hour, minute } = parseTime(time);
  return new Date(2000, 0, 1, hour, minute).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** Asks for notification permission (Android 13+). Returns whether it was granted. */
export async function ensurePermission() {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  return (await Notifications.requestPermissionsAsync()).granted;
}

/** Makes all scheduled notifications match the saved settings and data. Safe to call any time. */
export async function syncReminders(db: SQLiteDatabase) {
  const settings = await getReminderSettings(db);
  const { enabled, time } = settings;

  // Clear everything we own, then schedule what should exist.
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    scheduled
      .filter((n) => [CHECKIN_ID, WEEKLY_ID].includes(n.identifier) || n.identifier.startsWith(BILL_PREFIX) || n.identifier.startsWith(MATURITY_PREFIX))
      .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier).catch(() => {}))
  );
  if (!(await Notifications.getPermissionsAsync()).granted) return;

  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: 'Reminders',
    importance: AndroidImportance.DEFAULT,
  });

  if (settings.weekly) {
    await Notifications.scheduleNotificationAsync({
      identifier: WEEKLY_ID,
      content: {
        title: 'Your week in 30 seconds',
        body: 'See what came in, what went out and how many days you stayed on budget.',
        data: { url: '/week' },
      },
      // weekday: 1 = Sunday
      trigger: { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, weekday: 1, hour: 19, minute: 0, channelId: CHANNEL_ID },
    });
  }

  if (settings.bills) {
    await scheduleBillReminders(db);
    await scheduleMaturityReminders(db);
  }

  if (!enabled) return;
  await Notifications.scheduleNotificationAsync({
    identifier: CHECKIN_ID,
    content: {
      title: 'Did you stick to your budget today?',
      body: 'Log anything you spent and check in — keep your streak going.',
      data: { url: '/' },
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, ...parseTime(time), channelId: CHANNEL_ID },
  });
}

/** Turns the nightly reminder on/off. Returns false if permission was denied. */
export async function setCheckinReminder(db: SQLiteDatabase, enabled: boolean, time?: string) {
  if (enabled && !(await ensurePermission())) return false;
  await setSetting(db, 'reminder.checkin', enabled ? '1' : '0');
  if (time) await setSetting(db, 'reminder.checkinTime', time);
  await syncReminders(db);
  return true;
}

/** One-off reminders 2 days before and on the due date for unpaid bills in the next ~6 weeks. */
async function scheduleBillReminders(db: SQLiteDatabase) {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const horizon = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 42);
  const currency = (await getSetting(db, 'currency')) ?? 'INR';
  const occurrences = await listBillOccurrences(db, iso(now), iso(horizon));

  for (const occ of occurrences) {
    if (occ.paid) continue;
    const [y, m, d] = occ.dueDate.split('-').map(Number);
    const amount = formatMoney(occ.bill.amount, currency);
    const reminders = [
      { when: new Date(y, m - 1, d - 2, BILL_HOUR), suffix: 'early', body: `${occ.bill.name} (${amount}) is due in 2 days.` },
      { when: new Date(y, m - 1, d, BILL_HOUR), suffix: 'due', body: `${occ.bill.name} (${amount}) is due today. Mark it paid in Vault.` },
    ];
    for (const r of reminders) {
      if (r.when <= now) continue;
      await Notifications.scheduleNotificationAsync({
        identifier: `${BILL_PREFIX}${occ.bill.id}-${occ.dueDate}-${r.suffix}`,
        content: { title: 'Bill reminder', body: r.body, data: { url: '/' } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: r.when, channelId: CHANNEL_ID },
      });
    }
  }
}

/** 7 days before and on the day an FD/RD (or anything with a maturity date) matures. */
async function scheduleMaturityReminders(db: SQLiteDatabase) {
  const now = new Date();
  const currency = (await getSetting(db, 'currency')) ?? 'INR';
  for (const inv of await listInvestments(db)) {
    if (!inv.maturity_date || inv.summary.maturityValue === null) continue;
    const [y, m, d] = inv.maturity_date.split('-').map(Number);
    const amount = formatMoney(inv.summary.maturityValue, currency);
    const reminders = [
      { when: new Date(y, m - 1, d - 7, BILL_HOUR), suffix: 'week', body: `${inv.name} matures in 7 days — ${amount}. Decide: renew or take the money?` },
      { when: new Date(y, m - 1, d, BILL_HOUR), suffix: 'day', body: `${inv.name} matures today — ${amount}. Open Vault to renew or close it.` },
    ];
    for (const r of reminders) {
      if (r.when <= now) continue;
      await Notifications.scheduleNotificationAsync({
        identifier: `${MATURITY_PREFIX}${inv.id}-${r.suffix}`,
        content: { title: 'Investment maturing', body: r.body, data: { url: `/investment?id=${inv.id}` } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: r.when, channelId: CHANNEL_ID },
      });
    }
  }
}

/** Turns bill or weekly reminders on/off. Returns false if permission was denied. */
export async function setReminderFlag(db: SQLiteDatabase, key: 'bills' | 'weekly', enabled: boolean) {
  if (enabled && !(await ensurePermission())) return false;
  await setSetting(db, `reminder.${key}`, enabled ? '1' : '0');
  await syncReminders(db);
  return true;
}

/** Opens the screen a notification points to when the user taps it. */
export function useNotificationRouting() {
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    const url = response?.notification.request.content.data?.url;
    if (typeof url === 'string') router.push(url as Href);
  }, [response]);
}
