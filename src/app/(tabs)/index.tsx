import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BillRow } from '@/components/bill-row';
import { Card } from '@/components/card';
import { DailyBars, SegmentToggle } from '@/components/charts';
import { AddFab } from '@/components/fab';
import { useFloatingBarHeight } from '@/components/floating-tab-bar';
import { Icon } from '@/components/icon';
import { SectionTitle, SettingsButton } from '@/components/screen-title';
import { TransactionRow } from '@/components/transaction-row';
import { useSnapshot } from '@/coach/snapshot';
import { listDailySpend, saveCheckin } from '@/db/daily-repo';
import { notifyDataChanged, useQuery } from '@/db/store';
import { fillDays } from '@/domain/charts';
import { topInsight } from '@/domain/insights';
import { useCurrency } from '@/hooks/use-currency';
import { useToday } from '@/hooks/use-today';
import { GettingStarted } from '@/components/getting-started';
import { InfoButton } from '@/components/info-button';
import { getFirstLogDate } from '@/db/checklist-repo';
import { daysBetween } from '@/domain/budget';
import { isEarned, payWords } from '@/domain/pay';
import { toISODate } from '@/lib/dates';
import { formatCompact, formatMoney } from '@/lib/money';
import { BUCKET_COLOR, TYPE_COLOR, usePalette } from '@/lib/palette';
import { formatTime, getReminderSettings, parseTime, setCheckinReminder } from '@/notifications/reminders';

/** The check-in card appears from this hour, or from the reminder time if that's earlier. */
const CHECKIN_FROM_HOUR = 18;

function greeting(hour: number) {
  if (hour < 5) return 'Good night';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function TodayScreen() {
  const db = useSQLiteContext();
  const currency = useCurrency();
  const colors = usePalette();
  const tabBarHeight = useFloatingBarHeight();
  const { data, today } = useToday();
  const { data: reminder } = useQuery('reminder', getReminderSettings);
  const { data: snapshot } = useSnapshot();
  const { data: firstLog } = useQuery('firstLogDate', getFirstLogDate);
  const insight = snapshot ? topInsight(snapshot, (m) => formatMoney(m, currency)) : null;

  if (!data) return <SafeAreaView className="flex-1 bg-canvas dark:bg-neutral-950" />;

  const { budget, left, spentToday, streak, checkin } = data;
  const over = left !== null && left < 0;
  const usedPct = budget ? Math.min(1, spentToday / budget) : 0;
  const hour = new Date().getHours();
  const checkinHour = reminder ? Math.min(CHECKIN_FROM_HOUR, parseTime(reminder.time).hour) : CHECKIN_FROM_HOUR;
  const showCheckin = !checkin && hour >= checkinHour;
  // Only salaries and weekly pay have a payday to count down to.
  const daysToPayday = data.nextPayday ? (snapshot?.daysLeft ?? null) : null;
  const words = payWords(data.schedule.frequency);
  const earned = isEarned(data.schedule.frequency);
  const plan = snapshot?.plan ?? null;

  async function checkIn(onBudget: boolean) {
    await saveCheckin(db, today, onBudget);
    notifyDataChanged();
  }

  async function enableReminder() {
    const ok = await setCheckinReminder(db, true);
    if (!ok) {
      Alert.alert('Notifications are off', 'Allow notifications for Vault in Android settings to get your daily reminders.');
    }
    notifyDataChanged();
  }

  const dateLabel = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-canvas dark:bg-neutral-950">
      <ScrollView contentContainerClassName="gap-4" contentContainerStyle={{ paddingBottom: tabBarHeight + 92 }}>
        {/* Greeting header */}
        <View className="flex-row items-center justify-between px-5 pt-4">
          <View className="flex-1">
            <Text className="text-sm font-medium text-muted">{dateLabel}</Text>
            <Text className="text-2xl font-bold text-ink dark:text-neutral-50">{greeting(hour)} 👋</Text>
          </View>
          <View className="flex-row items-center gap-2">
            {data.daysLogged >= 3 && (
            <Pressable
              onPress={() => router.push('/streak')}
              accessibilityLabel={`${streak.current} day streak`}
              className="h-10 flex-row items-center gap-1 rounded-full bg-orange-100 px-3 active:opacity-70 dark:bg-orange-500/20">
              <Icon name="local_fire_department" size={18} color="#f97316" />
              <Text className="text-sm font-bold text-orange-600 dark:text-orange-400">{streak.current}</Text>
            </Pressable>
            )}
            <SettingsButton />
          </View>
        </View>

        <GettingStarted />

        {/* Budget hero */}
        {budget !== null && left !== null ? (
          <Card onPress={() => router.push('/daily-budget')} className="mx-5 gap-4 p-5" accessibilityLabel="Daily budget">
            <View className="flex-row items-center justify-between">
              <View className="flex-row items-center gap-1.5">
                <Text className="text-sm font-medium text-muted">{over ? 'Over today’s budget by' : 'Left to spend today'}</Text>
                <InfoButton
                  title="Today’s budget"
                  text={
                    data.schedule.frequency === 'daily'
                      ? 'What’s left of your Needs + Wants money from what you’ve earned. Log your pay and it grows.'
                      : 'Your Needs + Wants money, shared over the days until you’re paid. Spend less today and tomorrow gets more.'
                  }
                />
              </View>
              {daysToPayday !== null && (
                <View className="flex-row items-center gap-1 rounded-full bg-brand-soft px-2.5 py-1 dark:bg-brand/25">
                  <Icon name="calendar_month" size={14} color={colors.brand} />
                  <Text className="text-xs font-semibold text-brand">
                    {daysToPayday} day{daysToPayday === 1 ? '' : 's'} to payday
                  </Text>
                </View>
              )}
            </View>
            <Text
              className={`-mt-2 text-5xl font-bold tabular-nums ${over ? 'text-expense' : 'text-ink dark:text-neutral-50'}`}
              selectable>
              {formatMoney(Math.abs(left), currency)}
            </Text>
            <View className="h-3 overflow-hidden rounded-full bg-brand-soft dark:bg-neutral-800">
              <View
                className={`h-3 rounded-full ${over ? 'bg-expense' : 'bg-brand'}`}
                style={{ width: `${Math.max(usedPct > 0 ? 3 : 0, usedPct * 100)}%` }}
              />
            </View>
            <View className="flex-row justify-between">
              <Text className="text-sm text-muted">
                Spent <Text className="font-semibold text-ink dark:text-neutral-100">{formatMoney(spentToday, currency)}</Text>
              </Text>
              <Text className="text-sm text-muted">
                Budget <Text className="font-semibold text-ink dark:text-neutral-100">{formatMoney(budget, currency)}</Text>
                {data.isCustomBudget ? ' · fixed' : ''}
              </Text>
            </View>
          </Card>
        ) : (
          <Card onPress={() => router.push('/payday')} className="mx-5 gap-2 p-5">
            <View className="h-12 w-12 items-center justify-center rounded-2xl bg-brand-soft">
              <Icon name="payments" size={26} color={colors.brand} />
            </View>
            <Text className="text-xl font-bold text-ink dark:text-neutral-50">Get a daily budget</Text>
            <Text className="text-base text-muted">
              {earned
                ? `Log what you earn and Vault works out how much you can spend — only from money you actually have.`
                : 'Plan this month’s salary and Vault works out how much you can spend each day.'}
            </Text>
            <Text className="mt-1 text-base font-semibold text-brand">{words.planCta} →</Text>
          </Card>
        )}

        {/* Bucket tiles */}
        {plan && snapshot && (
          <View className="flex-row gap-3 px-5">
            <StatTile
              label="Needs left"
              value={formatCompact(plan.needs - snapshot.spent.needs, currency)}
              pct={plan.needs ? snapshot.spent.needs / plan.needs : 0}
              color={BUCKET_COLOR.needs}
              onPress={() => router.push('/plan')}
            />
            <StatTile
              label="Wants left"
              value={formatCompact(plan.wants - snapshot.spent.wants, currency)}
              pct={plan.wants ? snapshot.spent.wants / plan.wants : 0}
              color={BUCKET_COLOR.wants}
              onPress={() => router.push('/plan')}
            />
            <StatTile
              label="Saved"
              value={formatCompact(snapshot.spent.savings, currency)}
              pct={plan.savings ? snapshot.spent.savings / plan.savings : 0}
              color={BUCKET_COLOR.savings}
              onPress={() => router.push('/goals')}
            />
          </View>
        )}

        {/* Spending trend — once there's a week of data to show */}
        {firstLog && daysBetween(firstLog, today) >= 7 && <SpendTrend budget={budget} currency={currency} />}

        {/* Ask Vault (the coach) */}
        <Pressable
          onPress={() => router.push('/coach')}
          className="mx-5 flex-row items-center gap-3 rounded-2xl bg-brand-soft px-4 py-3.5 active:opacity-70 dark:bg-brand/20">
          <Icon name={insight ? 'tips_and_updates' : 'auto_awesome'} size={22} color={colors.brand} />
          <View className="flex-1">
            <Text className="text-sm font-bold text-brand">Ask Vault</Text>
            <Text className="text-sm text-ink dark:text-neutral-200">
              {insight ? insight.text : 'Can I afford it? Where’s my money going? Ask anything.'}
            </Text>
          </View>
          <Icon name="chevron_right" size={20} color={colors.brand} />
        </Pressable>

        {/* Nightly check-in */}
        {showCheckin && (
          <Card className="mx-5 gap-3 p-5">
            <Text className="text-lg font-semibold text-ink dark:text-neutral-50">Did you stick to your budget today?</Text>
            {budget !== null && (
              <Text className="text-sm text-muted">
                You spent {formatMoney(spentToday, currency)} of {formatMoney(budget, currency)}.
              </Text>
            )}
            <View className="flex-row gap-3">
              <Pressable onPress={() => checkIn(true)} className="flex-1 items-center rounded-2xl bg-brand py-3 active:opacity-70">
                <Text className="text-base font-semibold text-white">Yes 👍</Text>
              </Pressable>
              <Pressable
                onPress={() => checkIn(false)}
                className="flex-1 items-center rounded-2xl bg-canvas py-3 active:opacity-70 dark:bg-neutral-800">
                <Text className="text-base font-semibold text-ink dark:text-neutral-200">Not quite</Text>
              </Pressable>
            </View>
          </Card>
        )}
        {checkin && (
          <Card className="mx-5 flex-row items-center gap-3 p-4">
            <View className="h-10 w-10 items-center justify-center rounded-full bg-income/10">
              <Icon name="check_circle" size={24} color={TYPE_COLOR.income} />
            </View>
            <Text className="flex-1 text-base text-ink dark:text-neutral-200">
              {checkin.on_budget ? 'Checked in — you stayed on budget today.' : 'Checked in. Tomorrow’s a fresh budget.'}
            </Text>
          </Card>
        )}

        {/* Bills due soon */}
        {data.billsDue.length > 0 && (
          <View>
            <SectionTitle title="Bills due" />
            <Card className="mx-5 overflow-hidden">
              {data.billsDue.map((occ) => (
                <BillRow key={`${occ.bill.id}:${occ.dueDate}`} occ={occ} currency={currency} />
              ))}
            </Card>
          </View>
        )}

        {/* Reminder nudge */}
        {reminder && !reminder.enabled && (
          <Pressable
            onPress={enableReminder}
            className="mx-5 flex-row items-center gap-3 rounded-2xl border border-dashed border-neutral-300 p-4 active:opacity-70 dark:border-neutral-700">
            <Icon name="notifications_active" size={22} color={colors.brand} />
            <Text className="flex-1 text-sm text-muted">Get your morning budget, a log reminder at {formatTime(reminder.time)} and a streak saver</Text>
            <Text className="text-sm font-semibold text-brand">Turn on</Text>
          </Pressable>
        )}

        {/* Today's transactions */}
        <View>
          <SectionTitle
            title="Today’s activity"
            right={
              <Text className="text-sm font-semibold tabular-nums text-muted">
                spent {formatMoney(spentToday, currency)}
              </Text>
            }
          />
          <Card className="mx-5 overflow-hidden">
            {data.todayTx.length === 0 ? (
              <View className="items-center gap-2 p-6">
                <View className="h-12 w-12 items-center justify-center rounded-full bg-brand-soft">
                  <Icon name="receipt_long" size={24} color={colors.brand} />
                </View>
                <Text className="text-center text-sm text-muted">
                  Nothing logged yet today. Tap <Text className="font-semibold text-brand">+</Text> after every spend —
                  even a {formatMoney(1000, currency)} tea.
                </Text>
              </View>
            ) : (
              data.todayTx.map((tx) => <TransactionRow key={tx.id} tx={tx} currency={currency} showDate={false} />)
            )}
          </Card>
        </View>
      </ScrollView>
      <AddFab />
    </SafeAreaView>
  );
}

function StatTile({
  label,
  value,
  pct,
  color,
  onPress,
}: {
  label: string;
  value: string;
  pct: number;
  color: string;
  onPress: () => void;
}) {
  return (
    <View className="flex-1">
      <Card onPress={onPress} className="gap-2 p-3.5">
        <Text className="text-xs font-medium text-muted" numberOfLines={1}>
          {label}
        </Text>
        <Text className="text-lg font-bold tabular-nums text-ink dark:text-neutral-50" numberOfLines={1}>
          {value}
        </Text>
        <View className="h-1.5 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
          <View className="h-1.5 rounded-full" style={{ width: `${Math.min(100, Math.max(0, pct * 100))}%`, backgroundColor: color }} />
        </View>
      </Card>
    </View>
  );
}

function SpendTrend({ budget, currency }: { budget: number | null; currency: string }) {
  const [range, setRange] = useState<7 | 30>(7);
  const today = toISODate(new Date());
  const start = fillDays(today, range, [])[0].date;
  const { data } = useQuery(`dailySpend:${range}:${today}`, (db) => listDailySpend(db, start, today));
  if (!data) return null;
  const days = fillDays(today, range, data);
  const total = days.reduce((s, d) => s + d.total, 0);
  const overDays = budget ? days.filter((d) => d.total > budget).length : 0;
  return (
    <Card className="mx-5 gap-3 p-4">
      <View className="flex-row items-center justify-between">
        <View>
          <Text className="text-base font-bold text-ink dark:text-neutral-50">Daily spending</Text>
          <Text className="text-xs text-muted">
            {formatMoney(total, currency)} in {range} days
            {budget ? ` · ${overDays} day${overDays === 1 ? '' : 's'} over budget` : ''}
          </Text>
        </View>
        <SegmentToggle
          options={[
            { value: 7 as const, label: '7D' },
            { value: 30 as const, label: '30D' },
          ]}
          value={range}
          onChange={setRange}
        />
      </View>
      <DailyBars days={days} budget={budget} format={(m) => formatMoney(m, currency)} />
      {budget !== null && (
        <View className="flex-row items-center gap-4">
          <View className="flex-row items-center gap-1.5">
            <View className="h-2.5 w-2.5 rounded-sm bg-brand" />
            <Text className="text-xs text-muted">Within budget</Text>
          </View>
          <View className="flex-row items-center gap-1.5">
            <View className="h-2.5 w-2.5 rounded-sm bg-expense" />
            <Text className="text-xs text-muted">Over</Text>
          </View>
          <View className="flex-row items-center gap-1.5">
            <View className="h-0.5 w-4 bg-neutral-500" />
            <Text className="text-xs text-muted">Daily budget {formatMoney(budget, currency)}</Text>
          </View>
        </View>
      )}
    </Card>
  );
}
