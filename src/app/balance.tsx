import { Host, TextInput } from '@expo/ui';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';

import { AppButton } from '@/components/button';
import { Card } from '@/components/card';
import { getNetWorth, setOpeningBalance } from '@/db/net-worth-repo';
import { notifyDataChanged, useQuery } from '@/db/store';
import { openingFor } from '@/domain/net-worth';
import { useCurrency } from '@/hooks/use-currency';
import { formatMoney, isZeroInput, minorToInput, parseMoney } from '@/lib/money';
import { usePalette } from '@/lib/palette';

type Worth = Awaited<ReturnType<typeof getNetWorth>>;

export default function BalanceScreen() {
  const { data } = useQuery('networth', getNetWorth);
  if (!data) return null;
  return <BalanceForm worth={data} />;
}

function BalanceForm({ worth }: { worth: Worth }) {
  const db = useSQLiteContext();
  const colors = usePalette();
  const currency = useCurrency();
  const fmt = (m: number) => formatMoney(m, currency);
  // A negative balance isn't pre-filled as 0 — saving that by accident would rewrite history.
  const short = worth.opening !== null && worth.inHand < 0;
  const [text, setText] = useState(worth.opening === null || short ? '' : minorToInput(worth.inHand));
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const trimmed = text.trim();
    if (trimmed === '') return setError('Enter what your bank + wallet show, like 40000.');
    const amount = isZeroInput(trimmed) ? 0 : parseMoney(trimmed);
    if (amount === null) return setError('Enter the amount, like 40000.');
    await setOpeningBalance(db, openingFor(amount, worth.inHandFromLogs));
    notifyDataChanged();
    router.back();
  }

  const { totals } = worth;
  const opening = worth.opening ?? 0;
  const rows: [string, string][] = [
    ['Money you already had', fmt(opening)],
    ['+ Income logged', fmt(totals.income)],
    ['− Spent', fmt(totals.expense)],
    ['− Put in Savings', fmt(totals.saving)],
  ];
  const returned = worth.inHandFromLogs - (totals.income - totals.expense - totals.saving);
  if (returned > 0) rows.push(['+ Taken out of accounts / closed investments', fmt(returned)]);

  return (
    <ScrollView className="flex-1 bg-canvas dark:bg-neutral-950" contentContainerClassName="gap-5 p-5" keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <View className="gap-1">
        <Text className="text-2xl font-bold text-ink">How much do you have right now?</Text>
        <Text className="text-base leading-6 text-muted">
          Add up your bank balance and the cash in your wallet — but not your savings or investments, Vault counts those
          separately. You only need to do this once; after that, everything you log keeps it up to date.
        </Text>
      </View>

      <View className="gap-2">
        <Text className="text-sm font-semibold uppercase tracking-wide text-muted">Bank + wallet today</Text>
        <Host matchContents={{ vertical: true }} style={{ width: '100%' }}>
          <TextInput
            defaultValue={text}
            placeholder="Amount"
            onChangeText={(t) => {
              setText(t);
              setError(null);
            }}
            keyboardType="decimal-pad"
            style={{ backgroundColor: colors.field, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, width: '100%' }}
            textStyle={{ fontSize: 28, fontWeight: '700', color: colors.text }}
          />
        </Host>
        {short && !error && (
          <Text className="text-sm leading-5 text-expense">
            Vault thinks you’re {fmt(-worth.inHand)} short. Type what your bank shows.
          </Text>
        )}
        {error && <Text className="text-sm text-expense">{error}</Text>}
      </View>

      <AppButton label="Save" onPress={save} />

      <Card className="gap-2.5 p-4">
        <Text className="text-base font-bold text-ink">How “Spending money” is worked out</Text>
        {rows.map(([label, value]) => (
          <View key={label} className="flex-row justify-between">
            <Text className="text-sm text-muted">{label}</Text>
            <Text className="text-sm font-semibold tabular-nums text-ink">{value}</Text>
          </View>
        ))}
        <View className="mt-1 flex-row justify-between border-t border-neutral-100 pt-2.5 dark:border-neutral-800">
          <Text className="text-sm font-bold text-ink">Spending money now</Text>
          <Text className={`text-sm font-bold tabular-nums ${worth.inHand < 0 ? 'text-expense' : 'text-ink'}`}>
            {worth.inHand < 0 ? '−' : ''}
            {fmt(Math.abs(worth.inHand))}
          </Text>
        </View>
        <Text className="text-xs leading-5 text-muted">
          If this doesn’t match your bank, just enter the real amount above — Vault adjusts “Money you already had”.
        </Text>
      </Card>
    </ScrollView>
  );
}
