import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { listCheckins, listLoggedDates } from '@/db/daily-repo';
import { useQuery } from '@/db/store';
import { computeStreak, monthGrid } from '@/domain/streak';
import { addMonths, formatMonth, monthRange, toISODate } from '@/lib/dates';

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

export default function StreakScreen() {
  const today = toISODate(new Date());
  const [month, setMonth] = useState(() => addMonths(new Date(), 0));
  const range = monthRange(month);
  const isThisMonth = range.from === monthRange(new Date()).from;

  const { data: logged } = useQuery('loggedDates', listLoggedDates);
  const { data: checkins } = useQuery(`checkins:${range.from}`, (db) => listCheckins(db, range.from, range.to));

  const days = new Set(logged ?? []);
  const streak = computeStreak(days, today);
  const onBudget = new Map((checkins ?? []).map((c) => [c.date, c.on_budget === 1]));

  return (
    <ScrollView className="flex-1 bg-canvas dark:bg-neutral-950" contentContainerClassName="gap-5 p-5 pb-16">
      <View className="items-center gap-1 rounded-3xl bg-orange-500 p-6">
        <Text className="text-5xl">🔥</Text>
        <Text className="text-5xl font-bold text-white">{streak.current}</Text>
        <Text className="text-base font-semibold text-white">day logging streak</Text>
        <Text className="mt-1 text-sm text-white/85">
          Best: {streak.best} {streak.best === 1 ? 'day' : 'days'}
          {streak.loggedToday ? ' · today done ✓' : ' · log or check in today to keep it'}
        </Text>
      </View>

      <View className="gap-3 rounded-2xl bg-white card-shadow p-4 dark:bg-neutral-900">
        <View className="flex-row items-center justify-between">
          <Pressable
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Previous month"
            onPress={() => setMonth((m) => addMonths(m, -1))}>
            <Text className="text-2xl text-brand">‹</Text>
          </Pressable>
          <Text className="text-base font-semibold text-neutral-800 dark:text-neutral-200">{formatMonth(month)}</Text>
          <Pressable
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Next month"
            accessibilityState={{ disabled: isThisMonth }}
            disabled={isThisMonth}
            onPress={() => setMonth((m) => addMonths(m, 1))}>
            <Text className={`text-2xl ${isThisMonth ? 'text-neutral-300 dark:text-neutral-700' : 'text-brand'}`}>›</Text>
          </Pressable>
        </View>

        <View className="flex-row">
          {WEEKDAYS.map((d, i) => (
            <Text key={i} className="flex-1 text-center text-xs font-semibold text-neutral-400">
              {d}
            </Text>
          ))}
        </View>
        {monthGrid(month).map((week, wi) => (
          <View key={wi} className="flex-row">
            {week.map((day, di) => {
              if (!day) return <View key={di} className="aspect-square flex-1" />;
              const isLogged = days.has(day);
              const checked = onBudget.get(day);
              const isToday = day === today;
              return (
                <View key={di} className="aspect-square flex-1 p-0.5">
                  <View
                    className={`flex-1 items-center justify-center rounded-lg ${
                      isLogged ? 'bg-orange-500' : 'bg-neutral-100 dark:bg-neutral-800'
                    } ${isToday ? 'border-2 border-brand' : ''}`}>
                    <Text
                      className={`text-sm font-medium ${
                        isLogged ? 'text-white' : day > today ? 'text-neutral-300 dark:text-neutral-700' : 'text-muted'
                      }`}>
                      {Number(day.slice(8))}
                    </Text>
                    {checked !== undefined && <Text className="text-[9px] leading-[10px]">{checked ? '✓' : '·'}</Text>}
                  </View>
                </View>
              );
            })}
          </View>
        ))}
        <Text className="text-xs text-muted">Orange = logged a spend or checked in. ✓ = said you stayed on budget.</Text>
      </View>
    </ScrollView>
  );
}
