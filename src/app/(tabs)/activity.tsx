import { router, useLocalSearchParams } from 'expo-router';
import { FlatList, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card } from '@/components/card';
import { AddFab } from '@/components/fab';
import { useFloatingBarHeight } from '@/components/floating-tab-bar';
import { Icon } from '@/components/icon';
import { ScreenTitle, SettingsButton } from '@/components/screen-title';
import { MoveRow } from '@/components/move-row';
import { TransactionRow } from '@/components/transaction-row';
import { listActivity, type ActivityFilter, type ActivityItem } from '@/db/activity-repo';
import { useQuery } from '@/db/store';
import { TX_TYPES, TX_TYPE_LABEL } from '@/db/types';
import { useCurrency } from '@/hooks/use-currency';
import { formatDay } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { usePalette } from '@/lib/palette';

type Day = { date: string; items: ActivityItem[]; spent: number };

const itemDate = (i: ActivityItem) => (i.kind === 'tx' ? i.tx.date : i.move.date);

function groupByDay(items: ActivityItem[]) {
  const days: Day[] = [];
  for (const item of items) {
    let last = days[days.length - 1];
    if (!last || last.date !== itemDate(item)) {
      last = { date: itemDate(item), items: [], spent: 0 };
      days.push(last);
    }
    last.items.push(item);
    if (item.kind === 'tx' && item.tx.type === 'expense') last.spent += item.tx.amount;
  }
  return days;
}

export default function ActivityScreen() {
  // The filter lives in the URL so other screens can deep-link into it.
  const params = useLocalSearchParams<{ type?: string }>();
  const type: ActivityFilter = params.type === 'moves' ? 'moves' : TX_TYPES.find((t) => t === params.type);
  const currency = useCurrency();
  const colors = usePalette();

  const { data, stale } = useQuery(`activity:${type ?? 'all'}`, (db) =>
    listActivity(db, type, (m) => formatMoney(m, currency))
  );
  const days = groupByDay(data ?? []);

  const tabBarHeight = useFloatingBarHeight();
  const filters: { value: ActivityFilter; label: string }[] = [
    { value: undefined, label: 'All' },
    ...TX_TYPES.map((t) => ({ value: t, label: TX_TYPE_LABEL[t] })),
    { value: 'moves', label: 'Moves' },
  ];

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-canvas dark:bg-neutral-950">
      <ScreenTitle title="Activity" right={<SettingsButton />} />
      <View className="flex-row flex-wrap gap-2 px-5 pb-3 pt-3">
        {filters.map((f) => {
          const on = f.value === type;
          return (
            <Pressable
              key={f.label}
              onPress={() => router.setParams({ type: f.value })}
              className={`rounded-full px-4 py-2 ${on ? 'bg-brand' : 'bg-white dark:bg-neutral-900'}`}
              style={on ? undefined : { boxShadow: '0px 1px 3px rgba(24,24,27,0.06)' }}>
              <Text className={`text-sm font-semibold ${on ? 'text-white' : 'text-ink dark:text-neutral-200'}`}>
                {f.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <FlatList
        style={{ opacity: stale ? 0.35 : 1 }} // previous filter's rows, until the new list loads
        data={days}
        keyExtractor={(d) => d.date}
        contentContainerClassName="gap-4 pt-1"
        contentContainerStyle={{ paddingBottom: tabBarHeight + 92 }}
        renderItem={({ item }) => (
          <View className="gap-2">
            <View className="flex-row items-center justify-between px-5">
              <Text className="text-sm font-bold text-ink dark:text-neutral-200">{formatDay(item.date)}</Text>
              {item.spent > 0 && (
                <Text className="text-xs font-medium text-muted">spent {formatMoney(item.spent, currency)}</Text>
              )}
            </View>
            <Card className="mx-5 overflow-hidden">
              {item.items.map((i) =>
                i.kind === 'tx' ? (
                  <TransactionRow key={`tx${i.tx.id}`} tx={i.tx} currency={currency} showDate={false} />
                ) : (
                  <MoveRow key={i.move.key} move={i.move} currency={currency} />
                )
              )}
            </Card>
          </View>
        )}
        ListEmptyComponent={
          data ? (
            <View className="items-center gap-3 p-10">
              <View className="h-14 w-14 items-center justify-center rounded-full bg-brand-soft">
                <Icon name="receipt_long" size={28} color={colors.brand} />
              </View>
              <Text className="text-center text-muted">Nothing here yet. Tap + to add your first entry.</Text>
            </View>
          ) : undefined
        }
      />
      <AddFab />
    </SafeAreaView>
  );
}
