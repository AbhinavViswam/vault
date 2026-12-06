import type { SQLiteDatabase } from 'expo-sqlite';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { listCheckins, listLoggedDates } from '@/db/daily-repo';
import { getCategoryBreakdown, getTotals } from '@/db/repo';
import { useQuery } from '@/db/store';
import { percentChange, weekRange } from '@/domain/planning';
import { useCurrency } from '@/hooks/use-currency';
import { fromISODate, toISODate } from '@/lib/dates';
import { formatMoney } from '@/lib/money';

async function loadWeek(db: SQLiteDatabase, offset: number) {
  const now = new Date();
  const week = weekRange(now, offset);
  const prev = weekRange(now, offset - 1);
  const range = { from: week.start, to: week.end };
  const [totals, prevTotals, breakdown, checkins, logged] = await Promise.all([
    getTotals(db, range),
    getTotals(db, { from: prev.start, to: prev.end }),
    getCategoryBreakdown(db, 'expense', range),
    listCheckins(db, week.start, week.end),
    listLoggedDates(db),
  ]);
  const today = toISODate(now);
  const lastDay = week.end < today ? week.end : today;
  const daysSoFar =
    week.start > today ? 0 : Math.round((fromISODate(lastDay).getTime() - fromISODate(week.start).getTime()) / 86_400_000) + 1;
  return {
    week,
    totals,
    prevTotals,
    top: breakdown[0] ?? null,
    breakdown: breakdown.slice(0, 5),
    onBudgetDays: checkins.filter((c) => c.on_budget === 1).length,
    checkinDays: checkins.length,
    loggedDays: logged.filter((d) => d >= week.start && d <= week.end).length,
    daysSoFar,
  };
}

export default function WeekScreen() {
  const currency = useCurrency();
  const [offset, setOffset] = useState(0);
  const { data } = useQuery(`week:${offset}`, (db) => loadWeek(db, offset));
  if (!data) return null;

  const { totals, prevTotals } = data;
  const net = totals.income - totals.expense;
  const change = percentChange(totals.expense, prevTotals.expense);
  const fmt = (s: string) => fromISODate(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

  return (
    <ScrollView className="flex-1 bg-canvas dark:bg-neutral-950" contentContainerClassName="gap-4 p-5 pb-16">
      <View className="flex-row items-center justify-between">
        <Pressable
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Previous week"
          onPress={() => setOffset((o) => o - 1)}>
          <Text className="text-2xl text-brand">‹</Text>
        </Pressable>
        <Text className="text-base font-semibold text-neutral-800 dark:text-neutral-200">
          {offset === 0 ? 'This week' : offset === -1 ? 'Last week' : ''} {fmt(data.week.start)} – {fmt(data.week.end)}
        </Text>
        <Pressable
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Next week"
          accessibilityState={{ disabled: offset === 0 }}
          disabled={offset === 0}
          onPress={() => setOffset((o) => o + 1)}>
          <Text className={`text-2xl ${offset === 0 ? 'text-neutral-300 dark:text-neutral-700' : 'text-brand'}`}>›</Text>
        </Pressable>
      </View>

      <View className="flex-row gap-3">
        <Stat label="Income" value={formatMoney(totals.income, currency)} className="text-income" />
        <Stat label="Spent" value={formatMoney(totals.expense, currency)} className="text-expense" />
      </View>
      <View className="flex-row gap-3">
        <Stat label="Net" value={formatMoney(net, currency)} className={net >= 0 ? 'text-income' : 'text-expense'} />
        <Stat label="Saved" value={formatMoney(totals.saving, currency)} className="text-saving" />
      </View>

      <View className="gap-3 rounded-2xl bg-white card-shadow p-4 dark:bg-neutral-900">
        <Line
          label="vs the week before"
          value={
            change === null
              ? 'Nothing to compare yet'
              : change === 0
                ? 'Same spending'
                : `${change > 0 ? '▲' : '▼'} ${Math.abs(change)}% ${change > 0 ? 'more' : 'less'} spent`
          }
          tone={change === null ? 'muted' : change > 0 ? 'bad' : 'good'}
        />
        <Line
          label="Stayed on budget"
          value={data.checkinDays ? `${data.onBudgetDays} of ${data.checkinDays} check-ins` : 'No check-ins yet'}
          tone={data.checkinDays && data.onBudgetDays === data.checkinDays ? 'good' : 'muted'}
        />
        <Line
          label="Days logged"
          value={`${data.loggedDays} of ${data.daysSoFar}`}
          tone={data.daysSoFar > 0 && data.loggedDays === data.daysSoFar ? 'good' : 'muted'}
        />
        <Line
          label="Biggest spend"
          value={data.top ? `${data.top.name} · ${formatMoney(data.top.total, currency)}` : '—'}
          tone="muted"
        />
      </View>

      {data.breakdown.length > 0 && (
        <View className="gap-3 rounded-2xl bg-white card-shadow p-4 dark:bg-neutral-900">
          <Text className="text-sm font-semibold uppercase tracking-wide text-muted">Where it went</Text>
          {data.breakdown.map((c) => (
            <View key={c.category_id} className="gap-1">
              <View className="flex-row justify-between">
                <Text className="text-sm text-neutral-800 dark:text-neutral-200">{c.name}</Text>
                <Text className="text-sm tabular-nums text-muted">{formatMoney(c.total, currency)}</Text>
              </View>
              <View className="h-2 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                <View
                  className="h-2 rounded-full bg-expense"
                  style={{ width: `${Math.max(4, (c.total / data.breakdown[0].total) * 100)}%` }}
                />
              </View>
            </View>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

function Stat({ label, value, className }: { label: string; value: string; className: string }) {
  return (
    <View className="flex-1 rounded-2xl bg-white card-shadow p-4 dark:bg-neutral-900">
      <Text className="text-xs font-medium text-muted">{label}</Text>
      <Text className={`mt-1 text-xl font-bold tabular-nums ${className}`} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
    </View>
  );
}

function Line({ label, value, tone }: { label: string; value: string; tone: 'good' | 'bad' | 'muted' }) {
  const color = tone === 'good' ? 'text-income' : tone === 'bad' ? 'text-expense' : 'text-neutral-800 dark:text-neutral-200';
  return (
    <View className="flex-row items-center justify-between gap-3">
      <Text className="text-sm text-muted">{label}</Text>
      <Text className={`flex-shrink text-right text-sm font-semibold ${color}`}>{value}</Text>
    </View>
  );
}
