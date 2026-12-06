import { Host, TextInput } from '@expo/ui';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { ScrollView, Text } from 'react-native';

import { AppButton } from '@/components/button';
import { closeInvestment, getInvestment } from '@/db/investments-repo';
import { notifyDataChanged, useQuery } from '@/db/store';
import { KIND_INFO } from '@/domain/investments';
import { useCurrency } from '@/hooks/use-currency';
import { useSaveGuard } from '@/hooks/use-save-guard';
import { toISODate } from '@/lib/dates';
import { formatMoney, isZeroInput, minorToInput, parseMoney } from '@/lib/money';
import { usePalette } from '@/lib/palette';

/** Close / withdraw an investment: asks what really came back, so gains and losses are exact. */
export default function InvestmentCloseScreen() {
  const { busy, guard } = useSaveGuard();
  const { id } = useLocalSearchParams<{ id: string }>();
  const db = useSQLiteContext();
  const currency = useCurrency();
  const colors = usePalette();
  const { data: inv } = useQuery(`investment:${id}`, (d) => getInvestment(d, Number(id)));
  const [amountText, setAmountText] = useState<string | null>(null); // null = untouched → estimate
  const [error, setError] = useState<string | null>(null);

  if (!inv || inv.status === 'closed') return null;
  const s = inv.summary;
  const fmt = (m: number) => formatMoney(m, currency);
  const received = amountText === null ? s.value : parseMoney(amountText);
  const diff = received === null ? null : received - s.invested;

  const closeOnce = guard(close);

  async function close() {
    if (received === null && !isZeroInput(amountText ?? '')) return setError('Enter the amount that reached your bank.');
    await closeInvestment(db, inv!, toISODate(new Date()), { received: received ?? 0 });
    notifyDataChanged();
    router.back();
  }

  return (
    <>
      <Stack.Screen options={{ title: s.matured ? 'Close investment' : 'Withdraw early' }} />
      <ScrollView
        className="flex-1 bg-canvas dark:bg-neutral-950"
        contentContainerClassName="gap-5 p-5 pb-16"
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets>
        <Text className="text-base leading-6 text-muted">
          {KIND_INFO[inv.kind].emoji} {inv.name}: you put in {fmt(s.invested)}, and Vault estimates {fmt(s.value)}.
          {s.matured ? '' : ' Breaking it early can mean a penalty.'} How much did you get back?
        </Text>

        <Host matchContents={{ vertical: true }} style={{ width: '100%' }}>
          <TextInput
            autoFocus
            defaultValue={minorToInput(s.value)}
            onChangeText={(t) => {
              setAmountText(t);
              setError(null);
            }}
            placeholder="Amount received"
            keyboardType="decimal-pad"
            style={{ backgroundColor: colors.field, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, width: '100%' }}
            textStyle={{ fontSize: 28, fontWeight: '700', color: '#16a34a' }}
            placeholderTextColor={colors.textMuted}
          />
        </Host>

        {diff !== null && (
          <Text className={`text-sm leading-5 ${diff >= 0 ? 'text-income' : 'text-expense'}`}>
            {diff > 0
              ? `You earned ${fmt(diff)} — it's added to your income as Interest.`
              : diff < 0
                ? `You lost ${fmt(-diff)}. Only what you got back returns to your money — it isn't counted as a spend.`
                : 'You got back exactly what you put in.'}
          </Text>
        )}

        {error && <Text className="text-sm text-expense">{error}</Text>}

        <AppButton
          color="#16a34a"
          label={received !== null ? `Close · got ${fmt(received)}` : 'Close'}
          busy={busy}
          onPress={closeOnce}
        />
      </ScrollView>
    </>
  );
}
