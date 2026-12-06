import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { showAlert } from '@/components/alert';
import { Card } from '@/components/card';
import { Icon, type IconName } from '@/components/icon';
import { getPot, potHistory, removePotMove, type PotEntry } from '@/db/pots-repo';
import { notifyDataChanged, useQuery } from '@/db/store';
import { COMPOUNDING_LABEL, formatRate } from '@/domain/investments';
import { useCurrency } from '@/hooks/use-currency';
import { fromISODate } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { usePalette } from '@/lib/palette';

/** One savings pot: balance, interest, actions and history. */
export default function PotScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const db = useSQLiteContext();
  const currency = useCurrency();
  const colors = usePalette();
  const { data: pot } = useQuery(`pot:${id}`, (d) => getPot(d, Number(id)));
  const { data: history } = useQuery(`pot-history:${id}`, (d) => potHistory(d, Number(id)));
  if (!pot) return null;
  const fmt = (m: number) => formatMoney(m, currency);
  const go = (mode: string) => router.push({ pathname: '/pot-move', params: { id, mode } });

  function onEntryPress(e: PotEntry) {
    if (e.kind === 'deposit' || e.kind === 'spent') {
      router.push({ pathname: '/transaction', params: { id: String(e.id) } });
      return;
    }
    showAlert('Remove this entry?', 'The account’s balance will be worked out again without it.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          await removePotMove(db, e.id);
          notifyDataChanged();
        },
      },
    ]);
  }

  return (
    <>
      <Stack.Screen
        options={{
          title: pot.name,
          headerRight: () =>
            pot.archived ? null : (
              <Pressable
                hitSlop={10}
                accessibilityLabel="Edit account"
                onPress={() => router.push({ pathname: '/pot-edit', params: { id } })}>
                <Icon name="edit" size={22} color={colors.text} />
              </Pressable>
            ),
        }}
      />
      <ScrollView className="flex-1 bg-canvas" contentContainerClassName="gap-4 p-5 pb-16">
        <Card className="items-center gap-1 p-6">
          <Text className="text-5xl">{pot.emoji}</Text>
          <Text className="mt-2 text-sm font-medium text-muted">Balance</Text>
          <Text className="text-4xl font-bold tabular-nums text-ink">{fmt(pot.summary.balance)}</Text>
          {pot.rate_bp > 0 && (
            <Text className="text-sm font-semibold text-income">
              {pot.summary.interest >= 0 ? '+' : '−'}
              {fmt(Math.abs(pot.summary.interest))} interest · {formatRate(pot.rate_bp)}{' '}
              {COMPOUNDING_LABEL[pot.compounding].toLowerCase()}
            </Text>
          )}
        </Card>

        {pot.archived ? (
          <Text className="text-center text-sm text-muted">This account is closed. Its history is kept below.</Text>
        ) : (
          <View className="flex-row gap-3">
            <Action icon="add" label="Add" color="#2563eb" onPress={() => go('add')} />
            <Action icon="arrow_downward" label="Withdraw" color="#16a34a" onPress={() => go('withdraw')} />
            <Action icon="shopping_bag" label="Spend" color="#e11d48" onPress={() => go('spend')} />
            <Action icon="swap_horiz" label="Move" color={colors.brand} onPress={() => go('transfer')} />
            <Action icon="fact_check" label="Correct" color="#d97706" onPress={() => go('set')} />
          </View>
        )}

        <Text className="mt-2 text-base font-bold text-ink">History</Text>
        {history && history.length === 0 && (
          <Text className="text-sm text-muted">
            Nothing here yet. Tap Add to put money in, or Correct to enter today’s balance.
          </Text>
        )}
        {history && history.length > 0 && (
          <Card className="overflow-hidden">
            {history.map((e, i) => (
              <Pressable
                key={`${e.kind}-${e.id}`}
                onPress={() => onEntryPress(e)}
                className={`flex-row items-center gap-3 px-4 py-3 active:bg-neutral-50 dark:active:bg-neutral-800 ${i ? 'border-t border-neutral-100 dark:border-neutral-800' : ''}`}>
                <View className="flex-1">
                  <Text className="text-base font-medium text-ink" numberOfLines={1}>
                    {entryTitle(e)}
                  </Text>
                  <Text className="text-xs text-muted">
                    {fromISODate(e.date).toLocaleDateString(undefined, {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })}
                    {e.note && e.kind !== 'deposit' ? ` · ${e.note}` : ''}
                  </Text>
                </View>
                <Text className={`text-base font-semibold tabular-nums ${entryColor(e)}`}>{entryAmount(e, fmt)}</Text>
              </Pressable>
            ))}
          </Card>
        )}
        <Text className="text-xs leading-5 text-muted">
          Tap a deposit or spend to edit it. Tap a withdrawal, move or correction to remove it.
        </Text>
      </ScrollView>
    </>
  );
}

function Action({ icon, label, color, onPress }: { icon: IconName; label: string; color: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      className="flex-1 items-center gap-1.5 rounded-2xl bg-white py-3 active:opacity-70 dark:bg-neutral-900">
      <View className="h-10 w-10 items-center justify-center rounded-full" style={{ backgroundColor: `${color}1f` }}>
        <Icon name={icon} size={22} color={color} />
      </View>
      <Text className="text-xs font-semibold text-ink">{label}</Text>
    </Pressable>
  );
}

function entryTitle(e: PotEntry) {
  switch (e.kind) {
    case 'deposit':
      return e.note || 'Saved';
    case 'withdraw':
      return 'Withdrawn to spend';
    case 'spent':
      return `Spent · ${e.note}`;
    case 'transfer-in':
      return `From ${e.otherPot}`;
    case 'transfer-out':
      return `To ${e.otherPot}`;
    case 'set':
      return 'Balance corrected';
  }
}

function entryColor(e: PotEntry) {
  if (e.kind === 'deposit' || e.kind === 'transfer-in') return 'text-saving';
  if (e.kind === 'set') return 'text-ink';
  if (e.kind === 'spent') return 'text-expense';
  return 'text-muted';
}

function entryAmount(e: PotEntry, fmt: (m: number) => string) {
  if (e.kind === 'set') return `= ${fmt(e.amount)}`;
  return `${e.kind === 'deposit' || e.kind === 'transfer-in' ? '+' : '−'}${fmt(e.amount)}`;
}
