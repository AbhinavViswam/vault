import { Host, TextInput } from '@expo/ui';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { ScrollView, Text } from 'react-native';

import { addTopUp, getInvestment, setCurrentValue } from '@/db/investments-repo';
import { accountTooLow } from '@/db/pots-repo';
import { notifyDataChanged, useQuery } from '@/db/store';
import { KIND_INFO } from '@/domain/investments';
import { useCurrency } from '@/hooks/use-currency';
import { toISODate } from '@/lib/dates';
import { formatMoney, parseMoney } from '@/lib/money';
import { usePalette } from '@/lib/palette';
import { AppButton } from '@/components/button';
import { FundingPicker } from '@/components/funding-picker';
import type { Funding } from '@/db/investments-repo';
import { useSaveGuard } from '@/hooks/use-save-guard';

/** "+ Add money" to an investment, or "Update current value" for market-linked ones. */
export default function InvestmentAddScreen() {
  const { busy, guard } = useSaveGuard();
  const { id, mode } = useLocalSearchParams<{ id: string; mode?: 'add' | 'value' }>();
  const isValue = mode === 'value';
  const db = useSQLiteContext();
  const currency = useCurrency();
  const colors = usePalette();
  const { data: inv } = useQuery(`investment:${id}`, (d) => getInvestment(d, Number(id)));

  const [amountText, setAmountText] = useState('');
  const [funding, setFunding] = useState<Funding>('month');
  const [error, setError] = useState<string | null>(null);

  if (!inv) return null;
  const today = toISODate(new Date());
  const amount = parseMoney(amountText);
  const info = KIND_INFO[inv.kind];

  const saveOnce = guard(save);

  async function save() {
    if (!amount) return setError(isValue ? 'Enter what it’s worth today.' : 'Enter how much you added.');
    const low = isValue ? null : await accountTooLow(db, funding, amount);
    if (low) return setError(`There’s only ${formatMoney(Math.max(0, low.balance), currency)} in ${low.name}.`);
    if (isValue) await setCurrentValue(db, inv!.id, amount, today);
    else await addTopUp(db, inv!, amount, today, funding);
    notifyDataChanged();
    router.back();
  }

  async function useEstimate() {
    await setCurrentValue(db, inv!.id, null, today);
    notifyDataChanged();
    router.back();
  }

  return (
    <>
      <Stack.Screen options={{ title: isValue ? 'Current value' : `Add to ${inv.name}` }} />
      <ScrollView
        className="flex-1 bg-canvas dark:bg-neutral-950"
        contentContainerClassName="gap-5 p-5 pb-16"
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets>
        <Text className="text-base text-muted">
          {isValue
            ? `${info.emoji} ${inv.name} — we estimate ${formatMoney(inv.summary.value, currency)}. What does your app or statement say today?`
            : `${info.emoji} ${inv.name} is worth ${formatMoney(inv.summary.value, currency)} now.`}
        </Text>

        <Host matchContents={{ vertical: true }} style={{ width: '100%' }}>
          <TextInput
            autoFocus
            defaultValue=""
            onChangeText={(t) => {
              setAmountText(t);
              setError(null);
            }}
            placeholder={isValue ? 'Value today' : 'Amount'}
            keyboardType="decimal-pad"
            style={{ backgroundColor: colors.field, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, width: '100%' }}
            textStyle={{ fontSize: 28, fontWeight: '700', color: '#2563eb' }}
            placeholderTextColor={colors.textMuted}
          />
        </Host>

        {!isValue && <FundingPicker value={funding} onChange={setFunding} allowNone={false} />}

        {error && <Text className="text-sm text-expense">{error}</Text>}

        <AppButton color="#2563eb" label={isValue ? 'Save value' : amount ? `Add ${formatMoney(amount, currency)}` : 'Add money'} busy={busy} onPress={saveOnce} />
        {isValue && inv.current_value !== null && (
          <AppButton color="#2563eb" variant="text" label="Go back to the estimate" onPress={useEstimate} />
        )}
      </ScrollView>
    </>
  );
}
