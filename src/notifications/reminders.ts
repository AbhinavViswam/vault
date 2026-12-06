import * as Notifications from 'expo-notifications';
import { AndroidImportance, AndroidNotificationVisibility } from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';

import { router, type Href } from 'expo-router';
import { useEffect } from 'react';

import { loadSnapshot } from '@/coach/snapshot';
import { listBillOccurrences } from '@/db/bills-repo';
import { getCustomDailyBudget, getSpendOn, listCheckins, listLoggedDates } from '@/db/daily-repo';
import { listGoals } from '@/db/goals-repo';
import { listInvestments } from '@/db/investments-repo';
import { getSetting, setSetting } from '@/db/repo';
import { KIND_INFO } from '@/domain/investments';
import {
  instantAlerts,
  isoDay,
  planNotifications,
  type NotifyGroup,
  type PlanInput,
} from '@/domain/notify-plan';
import { formatMoney } from '@/lib/money';

/**
 * Local notifications only — planned on the phone from your own data, no push server.
 * Re-planned whenever the app opens, data changes, or the background refresh runs.
 */

export const DEFAULT_CHECKIN_TIME = '21:00';

/** Our scheduled notifications all start with this, so we can replace them safely. */
const ID_PREFIX = 'v-';
/** Ids used by older versions of Vault, cleaned up on first run. */
const LEGACY = ['nightly-checkin', 'weekly-review'];
const LEGACY_PREFIXES = ['bill-', 'maturity-'];

/**
 * "-p" = private: on a locked phone Android hides the text (amounts) — "Contents hidden".
 * Android can't change an existing channel's lock-screen setting, so these are new ids; the old
 * ones are deleted in ensureChannels().
 */
const CHANNELS: Record<NotifyGroup, { id: string; name: string; importance: AndroidImportance }> = {
  habits: { id: 'habits-p', name: 'Daily habits', importance: AndroidImportance.DEFAULT },
  spending: { id: 'spending-p', name: 'Spending alerts', importance: AndroidImportance.HIGH },
  good: { id: 'good-news-p', name: 'Good news', importance: AndroidImportance.DEFAULT },
  money: { id: 'money-p', name: 'Payday & money', importance: AndroidImportance.HIGH },
  friendly: { id: 'friendly-p', name: 'Friendly nudges', importance: AndroidImportance.DEFAULT },
};
const OLD_CHANNELS = ['reminders', 'habits', 'spending', 'good-news', 'money', 'friendly'];

// Per-phone state (not backed up): what was already sent.
const SENT_KEY = 'device.notify.sent';
const ALERTED_KEY = 'device.notify.alerted';
/** Today's planned notification times, and how many earlier ones already fired. */
const PLANNED_KEY = 'device.notify.planned';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

// ── Settings ──────────────────────────────────────────────────────

export type ReminderSettings = {
  /** Daily habits (morning budget, log reminder, streak). Stored as the old "nightly check-in" flag. */
  enabled: boolean;
  time: string;
  /** Payday & money (bills, maturities, payday…). Stored as the old "bills" flag. */
  bills: boolean;
  /** Good news (weekly recap, month summary, goals). Stored as the old "weekly" flag. */
  weekly: boolean;
  spending: boolean;
  /** One light message around noon (how's your day, water, tips…). */
  friendly: boolean;
};

export type ReminderFlag = 'bills' | 'weekly' | 'spending' | 'friendly';

export async function getReminderSettings(db: SQLiteDatabase): Promise<ReminderSettings> {
  const [enabled, time, bills, weekly, spending, friendly] = await Promise.all([
    getSetting(db, 'reminder.checkin'),
    getSetting(db, 'reminder.checkinTime'),
    getSetting(db, 'reminder.bills'),
    getSetting(db, 'reminder.weekly'),
    getSetting(db, 'reminder.spending'),
    getSetting(db, 'reminder.friendly'),
  ]);
  return {
    enabled: enabled === '1',
    time: time && /^\d{2}:\d{2}$/.test(time) ? time : DEFAULT_CHECKIN_TIME,
    bills: bills !== '0',
    weekly: weekly !== '0',
    spending: spending !== '0',
    friendly: friendly !== '0',
  };
}

function groupsOf(s: ReminderSettings): Record<NotifyGroup, boolean> {
  return { habits: s.enabled, spending: s.spending, good: s.weekly, money: s.bills, friendly: s.friendly };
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

/**
 * Turns Daily habits on/off (and sets the evening time). Returns false if permission was denied.
 * Saves straight away (so the switch moves instantly); re-planning happens in the background.
 */
export async function setCheckinReminder(db: SQLiteDatabase, enabled: boolean, time?: string) {
  if (enabled && !(await ensurePermission())) return false;
  await setSetting(db, 'reminder.checkin', enabled ? '1' : '0');
  if (time) await setSetting(db, 'reminder.checkinTime', time);
  void syncReminders(db);
  return true;
}

/** Turns a notification group on/off. Returns false if permission was denied. */
export async function setReminderFlag(db: SQLiteDatabase, key: ReminderFlag, enabled: boolean) {
  if (enabled && !(await ensurePermission())) return false;
  await setSetting(db, `reminder.${key}`, enabled ? '1' : '0');
  void syncReminders(db);
  return true;
}

// ── Test & diagnosis ──────────────────────────────────────────────

export type NotifyCheck = {
  permission: boolean;
  /** Notification groups the user switched off in Android's settings for Vault. */
  blockedChannels: string[];
  scheduled: number;
};

/**
 * Settings → "Send a test notification": one now, one in a minute (close the app to check that
 * the phone lets Vault wake up — Xiaomi/Oppo/Vivo need Autostart). Reports what could block them.
 */
export async function sendTestNotifications(): Promise<NotifyCheck> {
  const permission = await ensurePermission();
  if (!permission) return { permission, blockedChannels: [], scheduled: 0 };
  await ensureChannels();
  const blockedChannels: string[] = [];
  for (const c of Object.values(CHANNELS)) {
    const ch = await Notifications.getNotificationChannelAsync(c.id);
    if (ch && ch.importance === AndroidImportance.NONE) blockedChannels.push(c.name);
  }
  // Not "v-…" ids, so a re-plan in the meantime doesn't cancel them.
  await Notifications.scheduleNotificationAsync({
    identifier: 'test-now',
    content: { title: 'Vault test 🔔', body: 'Notifications work. You’ll get one more in a minute.' },
    trigger: { channelId: CHANNELS.habits.id },
  });
  await Notifications.scheduleNotificationAsync({
    identifier: 'test-later',
    content: { title: 'Vault test, 1 minute later ⏰', body: 'Reminders reach you even when Vault is closed. 👍' },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(Date.now() + 60_000), channelId: CHANNELS.habits.id },
  });
  const scheduled = (await Notifications.getAllScheduledNotificationsAsync()).filter((n) => n.identifier.startsWith(ID_PREFIX)).length;
  return { permission, blockedChannels, scheduled };
}

// ── "Already sent" bookkeeping ────────────────────────────────────

async function readJson<T>(db: SQLiteDatabase, key: string, fallback: T): Promise<T> {
  try {
    return { ...fallback, ...(JSON.parse((await getSetting(db, key)) ?? '{}') as Partial<T>) };
  } catch {
    return fallback;
  }
}

/** Instant alerts sent today. */
async function getInstantToday(db: SQLiteDatabase, today: string) {
  const v = await readJson(db, SENT_KEY, { date: '', count: 0 });
  return v.date === today ? v.count : 0;
}

/** Scheduled notifications that already went off today (they count toward the daily limit). */
async function firedPlannedToday(db: SQLiteDatabase, today: string) {
  const v = await readJson(db, PLANNED_KEY, { date: '', times: [] as number[], fired: 0 });
  if (v.date !== today) return 0;
  return v.fired + v.times.filter((t) => t <= Date.now()).length;
}

async function getSentToday(db: SQLiteDatabase, today: string) {
  return (await getInstantToday(db, today)) + (await firedPlannedToday(db, today));
}

async function bumpSentToday(db: SQLiteDatabase, today: string, by: number) {
  await setSetting(db, SENT_KEY, JSON.stringify({ date: today, count: (await getInstantToday(db, today)) + by }));
}

async function getAlerted(db: SQLiteDatabase) {
  try {
    const v = JSON.parse((await getSetting(db, ALERTED_KEY)) ?? '[]');
    return new Set<string>(Array.isArray(v) ? v : []);
  } catch {
    return new Set<string>();
  }
}

// ── Gathering the data ────────────────────────────────────────────

function addDays(iso: string, n: number) {
  const [y, m, d] = iso.split('-').map(Number);
  return isoDay(new Date(y, m - 1, d + n));
}

async function buildPlanInput(db: SQLiteDatabase, settings: ReminderSettings): Promise<PlanInput> {
  const now = new Date();
  const today = isoDay(now);
  const yesterday = addDays(today, -1);
  const currency = (await getSetting(db, 'currency')) ?? 'INR';
  const snap = await loadSnapshot(db);

  // Monday of this week.
  const weekStart = addDays(today, -((now.getDay() + 6) % 7));
  const [customDaily, spentYesterday, bills, investments, checkins, logged, lastSyncAt, autoSync, sentToday] =
    await Promise.all([
      getCustomDailyBudget(db),
      getSpendOn(db, yesterday),
      listBillOccurrences(db, today, addDays(today, 42)),
      listInvestments(db),
      listCheckins(db, weekStart, today),
      listLoggedDates(db),
      getSetting(db, 'sync.lastSyncAt'),
      getSetting(db, 'sync.autoSync'),
      getSentToday(db, today),
    ]);

  // Yesterday's budget = what today's budget was before yesterday's spending was taken out.
  let yesterdayInfo: PlanInput['yesterday'] = null;
  // (With daily wages the budget isn't spread evenly, so this estimate doesn't apply.)
  if (yesterday >= snap.cycle.start && snap.todayBudget !== null && (customDaily !== null || snap.payFrequency !== 'daily')) {
    const budget =
      customDaily ?? Math.round((snap.todayBudget * snap.daysLeft + spentYesterday) / (snap.daysLeft + 1));
    yesterdayInfo = { budget, spent: spentYesterday };
  }

  const monthAgo = addDays(today, -30);
  return {
    now,
    today,
    groups: groupsOf(settings),
    logTime: settings.time,
    cycle: snap.cycle,
    daysLeft: snap.daysLeft,
    nextPayday: snap.nextPayday,
    payFrequency: snap.payFrequency,
    todayBudget: snap.todayBudget,
    tomorrowBudget: snap.tomorrowBudget,
    todayLeft: snap.todayLeft,
    spentToday: snap.spentToday,
    customDaily,
    yesterday: yesterdayInfo,
    streak: { current: snap.streak.current, loggedToday: snap.streak.loggedToday },
    plan: snap.plan,
    spent: snap.spent,
    categories: snap.categories,
    prevCategories: snap.prevCategories,
    bills: bills.map((b) => ({ name: b.bill.name, amount: b.bill.amount, dueDate: b.dueDate, paid: b.paid })),
    maturities: investments
      .filter((i) => i.maturity_date && i.summary.maturityValue !== null)
      .map((i) => ({ id: i.id, name: i.name, date: i.maturity_date!, value: i.summary.maturityValue! })),
    staleValues: investments.filter(
      (i) => KIND_INFO[i.kind].estimate && (i.value_date ?? i.created_at.slice(0, 10)) < monthAgo
    ).length,
    week: {
      daysLogged: logged.filter((d) => d >= weekStart && d <= today).length,
      daysOnBudget: checkins.filter((c) => c.on_budget === 1).length,
      spent: 0,
    },
    cycleSaved: snap.spent.savings,
    cycleIncome: snap.planIncome,
    sync: { connected: lastSyncAt !== null, lastSyncAt, autoSync: autoSync !== '0' },
    sentToday,
    fmt: (m) => formatMoney(m, currency),
  };
}

// ── Scheduling ────────────────────────────────────────────────────

async function ensureChannels() {
  await Promise.all(
    Object.values(CHANNELS).map((c) =>
      Notifications.setNotificationChannelAsync(c.id, {
        name: c.name,
        importance: c.importance,
        lockscreenVisibility: AndroidNotificationVisibility.PRIVATE,
      })
    )
  );
  // Older channels (single "Reminders", then the public ones) are replaced by the ones above.
  await Promise.all(OLD_CHANNELS.map((id) => Notifications.deleteNotificationChannelAsync(id).catch(() => {})));
}

let tail: Promise<void> = Promise.resolve();
let pending: Promise<void> | null = null;

/**
 * Re-plans every upcoming notification from the latest data. Safe to call any time.
 * Never runs two at once (they'd cancel each other's work), and many calls in a row
 * collapse into one waiting re-plan — it reads the latest data when it starts anyway.
 */
export function syncReminders(db: SQLiteDatabase): Promise<void> {
  if (pending) return pending;
  pending = tail
    .then(() => {
      pending = null;
      return replan(db);
    })
    .catch(() => {});
  tail = pending;
  return pending;
}

async function replan(db: SQLiteDatabase) {
  const ours = async () =>
    (await Notifications.getAllScheduledNotificationsAsync())
      .map((n) => n.identifier)
      .filter(
        (id) => id.startsWith(ID_PREFIX) || LEGACY.includes(id) || LEGACY_PREFIXES.some((p) => id.startsWith(p))
      );
  const cancel = (ids: string[]) =>
    Promise.all(ids.map((id) => Notifications.cancelScheduledNotificationAsync(id).catch(() => {})));

  if (!(await Notifications.getPermissionsAsync()).granted) {
    await cancel(await ours());
    return;
  }

  // Work out the new plan FIRST. If anything here fails (DB busy, not migrated yet…) the reminders
  // already scheduled stay in place instead of being wiped.
  const settings = await getReminderSettings(db);
  const input = await buildPlanInput(db, settings);
  const fired = await firedPlannedToday(db, input.today);
  const plan = planNotifications(input);
  await ensureChannels();

  // Then swap: drop old ones that aren't in the new plan (same ids are simply replaced).
  const keep = new Set(plan.map((n) => `${ID_PREFIX}${n.id}`.slice(0, 120)));
  await cancel((await ours()).filter((id) => !keep.has(id)));
  await setSetting(
    db,
    PLANNED_KEY,
    JSON.stringify({
      date: input.today,
      fired,
      times: plan.filter((n) => isoDay(n.at) === input.today).map((n) => n.at.getTime()),
    })
  );
  await Promise.all(
    plan.map((n) =>
      Notifications.scheduleNotificationAsync({
        identifier: `${ID_PREFIX}${n.id}`.slice(0, 120),
        content: { title: n.title, body: n.body, data: { url: n.url } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: n.at, channelId: CHANNELS[n.group].id },
      }).catch(() => {})
    )
  );
}

/**
 * Sends alerts that depend on what was just logged (over budget, Needs/Wants used up,
 * a big spend, goal progress, streak milestones). Each one is sent only once.
 */
export function sendInstantAlerts(db: SQLiteDatabase): Promise<void> {
  // One at a time, in the same queue as re-planning: two callers (a screen + the background task)
  // could otherwise both read "not sent yet" and send the same alert twice.
  const run = tail.then(() => sendInstantAlertsNow(db)).catch(() => {});
  tail = run;
  return run;
}

async function sendInstantAlertsNow(db: SQLiteDatabase) {
  if (!(await Notifications.getPermissionsAsync()).granted) return;
  const settings = await getReminderSettings(db);
  const groups = groupsOf(settings);
  if (!groups.spending && !groups.good && !groups.habits) return;

  const today = isoDay(new Date());
  const currency = (await getSetting(db, 'currency')) ?? 'INR';
  const [snap, goals, alerted, recent] = await Promise.all([
    loadSnapshot(db),
    listGoals(db),
    getAlerted(db),
    // Only entries made in the last 10 minutes — never alert about old or restored data.
    db.getAllAsync<{ id: number; amount: number; category: string }>(
      `SELECT t.id, t.amount, c.name AS category FROM transactions t JOIN categories c ON c.id = t.category_id
       WHERE t.type = 'expense' AND t.created_at >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-10 minutes')`
    ),
  ]);

  const alerts = instantAlerts({
    today,
    cycleStart: snap.cycle.start,
    groups,
    todayBudget: snap.todayBudget,
    spentToday: snap.spentToday,
    plan: snap.plan,
    spent: snap.spent,
    recentExpenses: recent,
    goals: goals.map((g) => ({ id: g.id, name: g.name, target: g.target, saved: g.saved })),
    streak: { current: snap.streak.current, loggedToday: snap.streak.loggedToday },
    alerted,
    fmt: (m) => formatMoney(m, currency),
  });
  if (alerts.length === 0) return;

  // First time we see a threshold that's already crossed (e.g. right after an update), just remember it.
  const firstRun = (await getSetting(db, ALERTED_KEY)) === null;
  const sentToday = await getSentToday(db, today);
  let sent = 0;
  if (!firstRun) {
    await ensureChannels();
    // Respect the daily limit; the most urgent (first) alerts win.
    for (const a of alerts.slice(0, Math.max(0, 3 - sentToday))) {
      await Notifications.scheduleNotificationAsync({
        content: { title: a.title, body: a.body, data: { url: a.url } },
        trigger: { channelId: CHANNELS[a.group].id },
      });
      sent += 1;
    }
  }
  for (const a of alerts) alerted.add(a.key);
  await setSetting(db, ALERTED_KEY, JSON.stringify([...alerted].slice(-300)));
  if (sent) {
    await bumpSentToday(db, today, sent);
    await syncReminders(db); // fewer slots left today
  }
}

/** Opens the screen a notification points to when the user taps it. */
export function useNotificationRouting() {
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    const url = response?.notification.request.content.data?.url;
    if (typeof url === 'string') router.push(url as Href);
  }, [response]);
}
