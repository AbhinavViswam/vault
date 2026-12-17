import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { DateTimePicker } from '@expo/ui/community/datetime-picker';
import { AppState, Linking, Platform, ScrollView, View } from 'react-native';

import { showAlert } from '@/components/alert';
import { ChoiceSheet, InfoRow, ListSection, NavRow, ToggleRow } from '@/components/list';
import { SecuritySection } from '@/components/security-section';

import { exportBackup, pickBackupFile, restoreBackup } from '@/backup/backup';
import { getCustomDailyBudget } from '@/db/daily-repo';
import { setPaydayDay, setPayFrequency, setPayWeekday } from '@/db/plan-repo';
import { setSetting } from '@/db/repo';
import { notifyDataChanged, useQuery } from '@/db/store';
import { useCurrency } from '@/hooks/use-currency';
import { usePaySchedule } from '@/hooks/use-cycle';
import { PAY_FREQUENCIES, PAY_FREQUENCY_LABEL, WEEKDAYS, type PayFrequency } from '@/domain/pay';
import { ordinal } from '@/lib/dates';
import { CURRENCIES, formatMoney } from '@/lib/money';
import {
  formatTime,
  getReminderSettings,
  parseTime,
  sendTestNotifications,
  setCheckinReminder,
  setReminderFlag,
  syncReminders,
  type ReminderFlag,
} from '@/notifications/reminders';
import { canScheduleExactAlarms, openExactAlarmSettings } from '@/lib/native';
import { confirmDeleteDriveBackup, confirmRestoreFromDrive, formatSyncWhen, promptDriveConnectResult } from '@/sync/prompts';
import {
  connectGoogleDrive,
  disconnectGoogleDrive,
  pushToDrive,
  setAutoSync,
  setSyncFrequency,
  useSyncState,
  type SyncFrequency,
} from '@/sync/sync';

const SYNC_FREQUENCY_LABEL: Record<SyncFrequency, string> = {
  change: 'After every change',
  hourly: 'Every hour',
  daily: 'Once a day',
};
const SYNC_FREQUENCY_NOTE: Record<SyncFrequency, string> = {
  change: 'Changes upload automatically.',
  hourly: 'Changes upload at most once an hour.',
  daily: 'Changes upload once a day.',
};

const PAYDAY_DAYS = Array.from({ length: 31 }, (_, i) => i + 1);

const BUDGET_FOOTER: Record<PayFrequency, string> = {
  monthly: 'Budgets run from payday to the day before the next payday.',
  weekly: 'Budgets run week by week, from payday to payday.',
  daily: 'Your budget comes only from what you’ve earned — month by month.',
  irregular: 'Your budget comes only from what you’ve earned, spread over the rest of the month.',
};

const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Phone makers that block background work unless the user allows Autostart. */
const AUTOSTART_BRANDS = /xiaomi|redmi|poco|oppo|vivo|realme|oneplus|huawei|honor/i;

export default function SettingsScreen() {
  const db = useSQLiteContext();
  const currency = useCurrency();
  const sync = useSyncState();
  const schedule = usePaySchedule();
  const paydayDay = schedule.paydayDay;
  const { data: reminder } = useQuery('reminder', getReminderSettings);
  // "Alarms & reminders" permission → reminders fire on time. Re-checked when coming back from Android settings.
  const [exactAlarms, setExactAlarms] = useState(canScheduleExactAlarms);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') return;
      const now = canScheduleExactAlarms();
      setExactAlarms((before) => {
        if (now && !before) void syncReminders(db); // re-schedule them as exact alarms
        return now;
      });
    });
    return () => sub.remove();
  }, [db]);
  const { data: customDaily } = useQuery('dailyBudget', getCustomDailyBudget);
  const [pickingTime, setPickingTime] = useState(false);
  const [choosing, setChoosing] = useState<'currency' | 'payday' | 'frequency' | 'weekday' | 'syncFrequency' | null>(
    null,
  );

  async function onToggleFlag(key: ReminderFlag, enabled: boolean) {
    const ok = await setReminderFlag(db, key, enabled);
    if (!ok) {
      showAlert('Notifications are off', 'Allow notifications for Vault in Android settings.');
    }
    notifyDataChanged();
  }

  async function onTestNotification() {
    const check = await sendTestNotifications();
    if (!check.permission) {
      showAlert('Notifications are off', 'Allow notifications for Vault in Android settings, then try again.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open settings', onPress: () => Linking.openSettings() },
      ]);
      return;
    }
    const lines = [
      'You should see one now, and another in a minute — close Vault to check that one arrives too.',
      check.blockedChannels.length
        ? `These are switched off in Android’s settings for Vault: ${check.blockedChannels.join(', ')}.`
        : null,
      `${check.scheduled} reminder${check.scheduled === 1 ? '' : 's'} planned ahead.`,
      'No second one? Allow Autostart and set Battery saver to “No restrictions” for Vault.',
    ].filter(Boolean);
    showAlert('Test sent 🔔', lines.join('\n\n'), [
      { text: 'OK' },
      { text: 'App settings', onPress: () => Linking.openSettings() },
    ]);
  }

  async function onToggleReminder(enabled: boolean, time?: string) {
    const ok = await setCheckinReminder(db, enabled, time);
    if (!ok) {
      showAlert('Notifications are off', 'Allow notifications for Vault in Android settings to get your daily reminders.');
    }
    notifyDataChanged();
  }
  const [busy, setBusy] = useState(false);
  const working = busy || sync.busy;

  async function run(task: () => Promise<void>, failTitle: string) {
    setBusy(true);
    try {
      await task();
    } catch (e) {
      showAlert(failTitle, errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function onChangePayday(day: number) {
    await setPaydayDay(db, day);
    notifyDataChanged();
  }

  async function onChangeFrequency(f: PayFrequency) {
    await setPayFrequency(db, f);
    notifyDataChanged();
  }

  async function onChangeWeekday(d: number) {
    await setPayWeekday(db, d);
    notifyDataChanged();
  }

  async function onShowChecklist() {
    await setSetting(db, 'checklistHidden', '0');
    notifyDataChanged();
    router.dismissTo('/');
  }

  async function onChangeCurrency(code: string) {
    await setSetting(db, 'currency', code);
    notifyDataChanged();
  }

  // ── Google Drive ────────────────────────────────────────────────

  function confirmOverwriteDrive() {
    showAlert('Overwrite Google Drive?', "Drive's copy will be replaced with this device's data.", [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Overwrite',
        style: 'destructive',
        onPress: () => run(() => pushToDrive(db, { force: true }).then(() => {}), 'Sync failed'),
      },
    ]);
  }

  function onConnect() {
    run(async () => {
      const result = await connectGoogleDrive(db);
      promptDriveConnectResult({
        db,
        result,
        run,
        source: 'settings',
        onRestored: () => showAlert('Restored', 'Your data now matches Google Drive.'),
        onConnectedAsNew: () =>
          showAlert('Connected', 'Your data is now backed up to Google Drive.', [{ text: 'OK' }], {
            icon: 'check_circle',
            tone: 'success',
          }),
      });
    }, 'Could not connect');
  }

  function performSyncNow() {
    run(async () => {
      const result = await pushToDrive(db);
      if (result === 'deleted') {
        showAlert(
          'Drive backup was deleted',
          'Your Vault backup in Google Drive is gone — maybe it was deleted from another phone. Upload this phone’s data as a new backup, or disconnect Drive here?',
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Disconnect',
              style: 'destructive',
              onPress: () => run(() => disconnectGoogleDrive(db), 'Could not disconnect'),
            },
            {
              text: 'Upload',
              onPress: () =>
                run(async () => {
                  await pushToDrive(db, { force: true });
                }, 'Upload failed'),
            },
          ],
        );
      } else if (result === 'conflict') {
        showAlert('Drive has newer changes', 'Another device updated your Google Drive backup. Choose which copy to keep.', [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Use Drive data',
            onPress: () =>
              confirmRestoreFromDrive({
                db,
                run,
                onDone: () => showAlert('Restored', 'Your data now matches Google Drive.'),
              }),
          },
          { text: 'Use this device', style: 'destructive', onPress: confirmOverwriteDrive },
        ]);
      }
    }, 'Sync failed');
  }

  function onSyncNow() {
    showAlert(
      'Sync with Google Drive?',
      'Upload this device’s latest changes to your Google Drive backup?',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sync now', onPress: performSyncNow },
      ],
      { icon: 'cloud_sync', tone: 'brand' },
    );
  }

  function onDisconnect() {
    showAlert(
      'Disconnect Google Drive?',
      'Your data stays on this device. Do you want to keep your backup in Google Drive or delete it too?',
      [
        {
          text: 'Keep backup & disconnect',
          onPress: () => run(() => disconnectGoogleDrive(db), 'Error'),
        },
        {
          text: 'Delete backup & disconnect',
          style: 'destructive',
          onPress: () => confirmDeleteDriveBackup({ db, run }),
        },
        { text: 'Cancel', style: 'cancel' },
      ],
    );
  }

  // ── Manual file backup ──────────────────────────────────────────

  function onExport() {
    run(async () => {
      const backup = await exportBackup(db);
      await setSetting(db, 'sync.lastExportAt', backup.exportedAt);
    }, 'Backup failed');
  }

  async function onRestoreFile() {
    let picked;
    try {
      picked = await pickBackupFile();
    } catch (e) {
      showAlert('Restore failed', errorMessage(e));
      return;
    }
    if (!picked) return;
    const backup = picked;
    showAlert(
      'Replace all data?',
      `This backup from ${formatSyncWhen(backup.exportedAt)} has ${backup.transactions.length} transactions. Everything on this device will be replaced.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Restore',
          style: 'destructive',
          onPress: () =>
            run(async () => {
              await restoreBackup(db, backup);
              notifyDataChanged();
              showAlert('Restored', 'Your data has been restored.');
            }, 'Restore failed'),
        },
      ],
    );
  }

  const drive = sync.remoteDeleted
    ? 'Your Drive backup was deleted. Tap “Sync now” to upload this phone’s data again or disconnect.'
    : sync.conflict
      ? 'Another device changed your Drive backup. Tap “Sync now” to choose which copy to keep.'
      : sync.error
        ? `Last sync failed: ${sync.error}`
        : `Stored privately in a hidden Vault folder in your Google Drive. ${
            sync.autoSync ? SYNC_FREQUENCY_NOTE[sync.frequency] : 'Tap “Sync now” to upload changes.'
          }`;

  return (
    <View className="flex-1 bg-canvas dark:bg-neutral-950">
      <ScrollView contentContainerClassName="gap-6 pb-12 pt-2">
        <ListSection title="Money" footer={BUDGET_FOOTER[schedule.frequency]}>
          <NavRow
            icon="work"
            label="How I get paid"
            value={PAY_FREQUENCY_LABEL[schedule.frequency]}
            onPress={() => setChoosing('frequency')}
          />
          {schedule.frequency === 'monthly' && (
            <NavRow
              icon="calendar_month"
              label="Payday"
              value={`${ordinal(paydayDay)} of month`}
              onPress={() => setChoosing('payday')}
            />
          )}
          {schedule.frequency === 'weekly' && (
            <NavRow
              icon="calendar_month"
              label="Payday"
              value={`Every ${WEEKDAYS[schedule.weekday]}`}
              onPress={() => setChoosing('weekday')}
            />
          )}
          <NavRow
            icon="today"
            label="Daily budget"
            value={customDaily ? `${formatMoney(customDaily, currency)} fixed` : 'Automatic'}
            onPress={() => router.push('/daily-budget')}
          />
          <NavRow
            icon="payments"
            label={schedule.frequency === 'monthly' ? 'Plan this month’s salary' : 'Log pay & savings split'}
            onPress={() => router.push('/payday')}
          />
          <NavRow icon="receipt_long" iconColor="#d97706" label="Bills" onPress={() => router.push('/bills')} />
          <NavRow
            icon="category"
            iconColor="#db2777"
            label="Needs & Wants categories"
            onPress={() => router.push('/categories')}
          />
          <NavRow
            icon="currency_rupee"
            label="Currency"
            value={CURRENCIES.find((c) => c.code === currency)?.label ?? currency}
            onPress={() => setChoosing('currency')}
          />
        </ListSection>

        <ListSection
          title="Reminders"
          footer="Never more than 3 a day (plus one friendly nudge) — your evening reminder and bills or maturities due today always come through. Tap any notification to jump to the right screen.">
          <ToggleRow
            icon="wb_sunny"
            iconColor="#f97316"
            label="Daily habits"
            detail="Morning budget, log reminder, streak saver"
            value={reminder?.enabled ?? false}
            onChange={(v) => onToggleReminder(v)}
          />
          {reminder?.enabled && (
            <NavRow
              icon="alarm"
              label="Evening log reminder"
              value={formatTime(reminder.time)}
              onPress={() => setPickingTime(true)}
            />
          )}
          <ToggleRow
            icon="trending_up"
            iconColor="#e11d48"
            label="Spending alerts"
            detail="Over budget, Needs/Wants running out, big spends"
            value={reminder?.spending ?? true}
            onChange={(v) => onToggleFlag('spending', v)}
          />
          <ToggleRow
            icon="celebration"
            iconColor="#16a34a"
            label="Good news"
            detail="Saved yesterday, great weeks, month summary, goals"
            value={reminder?.weekly ?? true}
            onChange={(v) => onToggleFlag('weekly', v)}
          />
          <ToggleRow
            icon="payments"
            iconColor="#d97706"
            label="Payday & money"
            detail="Payday, bills, maturities, backups"
            value={reminder?.bills ?? true}
            onChange={(v) => onToggleFlag('bills', v)}
          />
          <ToggleRow
            icon="sentiment_satisfied"
            iconColor="#0ea5e9"
            label="Friendly nudges"
            detail="One a day around noon: how’s your day, water, money tips"
            value={reminder?.friendly ?? true}
            onChange={(v) => onToggleFlag('friendly', v)}
          />
          {AUTOSTART_BRANDS.test(
            Platform.OS === 'android' ? `${Platform.constants.Manufacturer} ${Platform.constants.Brand}` : '',
          ) && (
            <NavRow
              icon="rocket_launch"
              label="Keep reminders accurate"
              value="Autostart"
              onPress={() =>
                showAlert(
                  'Allow Autostart for Vault',
                  'Your phone stops apps from running in the background, so Vault can’t refresh your numbers for notifications.\n\nOn the next screen, open Autostart (or Battery saver → No restrictions) and turn it on for Vault.',
                  [
                    { text: 'Not now', style: 'cancel' },
                    { text: 'Open settings', onPress: () => Linking.openSettings() },
                  ],
                )
              }
            />
          )}
          {exactAlarms !== null && (
            <NavRow
              icon="alarm"
              label="On-time reminders"
              value={exactAlarms ? 'On' : 'Allow'}
              onPress={() =>
                exactAlarms
                  ? showAlert('On-time reminders are on', 'Your reminders arrive at the exact time you set.')
                  : showAlert(
                      'Get reminders on time',
                      'Without this, Android may delay reminders by a few minutes to save battery.\n\nOn the next screen, turn on “Allow setting alarms and reminders” for Vault.',
                      [
                        { text: 'Not now', style: 'cancel' },
                        { text: 'Open settings', onPress: () => void openExactAlarmSettings() },
                      ],
                    )
              }
            />
          )}
          <NavRow icon="notifications_active" label="Send a test notification" onPress={onTestNotification} />
        </ListSection>

        <SecuritySection />

        <ListSection title="Backup · Google Drive" footer={drive}>
          {!sync.available ? (
            <InfoRow icon="cloud" label="Drive sync" value="Needs a development build" />
          ) : !sync.user ? (
            <NavRow
              icon="cloud"
              label={sync.ready ? 'Connect Google Drive' : 'Checking…'}
              disabled={working || !sync.ready}
              onPress={onConnect}
            />
          ) : (
            [
              <InfoRow key="acct" icon="person" label="Account" value={sync.user.email} />,
              <InfoRow
                key="last"
                icon="sync"
                label="Last synced"
                value={working ? 'Syncing…' : formatSyncWhen(sync.lastSyncAt)}
              />,
              <ToggleRow
                key="auto"
                icon="cloud"
                label="Sync automatically"
                value={sync.autoSync}
                onChange={(v) => setAutoSync(db, v)}
              />,
              sync.autoSync && (
                <NavRow
                  key="freq"
                  icon="schedule"
                  label="Sync how often"
                  value={SYNC_FREQUENCY_LABEL[sync.frequency]}
                  onPress={() => setChoosing('syncFrequency')}
                />
              ),
              <NavRow key="now" icon="sync" label="Sync now" disabled={working} onPress={onSyncNow} />,
              <NavRow
                key="pull"
                icon="file_download"
                label="Restore from Drive"
                disabled={working}
                onPress={() =>
                  confirmRestoreFromDrive({
                    db,
                    run,
                    onDone: () => showAlert('Restored', 'Your data now matches Google Drive.'),
                  })
                }
              />,
              <NavRow
                key="delete-drive"
                icon="delete_forever"
                label="Delete Drive backup"
                destructive
                disabled={working}
                onPress={() => confirmDeleteDriveBackup({ db, run })}
              />,
              <NavRow key="off" label="Disconnect" destructive disabled={working} onPress={onDisconnect} />,
            ]
          )}
        </ListSection>

        <ListSection title="Backup · File" footer="Saves a .json copy you can keep anywhere (Files, email, another cloud).">
          <NavRow icon="ios_share" label="Export backup" disabled={working} onPress={onExport} />
          <NavRow icon="file_download" label="Restore from file" disabled={working} onPress={onRestoreFile} />
        </ListSection>

        <ListSection title="More">
          <NavRow icon="checklist" label="Show “Getting started” again" onPress={onShowChecklist} />
          <InfoRow icon="info" label="Version" value={Constants.expoConfig?.version ?? '1.0.0'} />
        </ListSection>
      </ScrollView>

      <ChoiceSheet
        visible={choosing === 'currency'}
        title="Currency"
        options={CURRENCIES.map((c) => ({ value: c.code as string, label: c.label }))}
        value={currency}
        onSelect={onChangeCurrency}
        onClose={() => setChoosing(null)}
      />
      <ChoiceSheet
        visible={choosing === 'frequency'}
        title="How do you get paid?"
        options={PAY_FREQUENCIES.map((f) => ({ value: f, label: PAY_FREQUENCY_LABEL[f] }))}
        value={schedule.frequency}
        onSelect={onChangeFrequency}
        onClose={() => setChoosing(null)}
      />
      <ChoiceSheet
        visible={choosing === 'syncFrequency'}
        title="Sync to Drive how often?"
        options={(Object.keys(SYNC_FREQUENCY_LABEL) as SyncFrequency[]).map((f) => ({
          value: f,
          label: SYNC_FREQUENCY_LABEL[f],
        }))}
        value={sync.frequency}
        onSelect={(f) => setSyncFrequency(db, f)}
        onClose={() => setChoosing(null)}
      />
      <ChoiceSheet
        visible={choosing === 'weekday'}
        title="Which day do you get paid?"
        options={WEEKDAYS.map((name, d) => ({ value: d, label: `Every ${name}` }))}
        value={schedule.weekday}
        onSelect={onChangeWeekday}
        onClose={() => setChoosing(null)}
      />
      <ChoiceSheet
        visible={choosing === 'payday'}
        title="Which day is your payday?"
        options={PAYDAY_DAYS.map((d) => ({ value: d, label: `${ordinal(d)} of every month` }))}
        value={paydayDay}
        onSelect={onChangePayday}
        onClose={() => setChoosing(null)}
      />

      {pickingTime && reminder && (
        <DateTimePicker
          mode="time"
          value={new Date(2000, 0, 1, parseTime(reminder.time).hour, parseTime(reminder.time).minute)}
          onValueChange={(_, d) => {
            setPickingTime(false);
            const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
            onToggleReminder(true, time);
          }}
          onDismiss={() => setPickingTime(false)}
        />
      )}
    </View>
  );
}
