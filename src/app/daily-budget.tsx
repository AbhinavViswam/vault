import { Host, Switch, TextInput } from '@expo/ui';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';

import { getCustomDailyBudget, setCustomDailyBudget } from '@/db/daily-repo';
import { notifyDataChanged, useQuery } from '@/db/store';
import { formatMoney, minorToInput, parseMoney } from '@/lib/money';
import { useCurrency } from '@/hooks/use-currency';
import { usePalette } from '@/lib/palette';
import { AppButton } from '@/components/button';
import type { PayFrequency } from '@/domain/pay';
import { usePaySchedule } from '@/hooks/use-cycle';

const AUTO_TEXT: Record<PayFrequency, string> = {
  monthly:
    'Each morning Vault takes what’s left of your Needs + Wants budget and spreads it over the days until payday. Spend less today and tomorrow’s budget grows.',
  weekly:
    'Each morning Vault takes what’s left of this week’s Needs + Wants and spreads it over the days until your next payday.',
  daily:
    'Your budget is what’s left of the Needs + Wants share of everything you’ve earned this month. Log today’s pay and it grows.',
  irregular:
    'Vault takes the Needs + Wants share of what you’ve earned this month and spreads what’s left over the rest of the month.',
};

export default function DailyBudgetScreen() {
  const { data: custom } = useQuery('dailyBudget', getCustomDailyBudget);
  if (custom === undefined) return null;
  return <DailyBudgetForm custom={custom} />;
}

function DailyBudgetForm({ custom }: { custom: number | null }) {
  const db = useSQLiteContext();
  const colors = usePalette();
  const schedule = usePaySchedule();
  const currency = useCurrency();
  const [auto, setAuto] = useState(custom === null);
  const [text, setText] = useState(custom ? minorToInput(custom) : '300');
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (auto) {
      await setCustomDailyBudget(db, null);
    } else {
      const amount = parseMoney(text);
      if (!amount) return setError('Enter a daily amount greater than 0.');
      await setCustomDailyBudget(db, amount);
    }
    notifyDataChanged();
    router.back();
  }

  return (
    <ScrollView className="flex-1 bg-canvas dark:bg-neutral-950" contentContainerClassName="gap-5 p-5">
      <View className="gap-3 rounded-2xl bg-white card-shadow p-4 dark:bg-neutral-900">
        <Host matchContents={{ vertical: true }} style={{ width: '100%' }} seedColor={colors.brand}>
          <Switch label="Automatic" value={auto} onValueChange={setAuto} />
        </Host>
        <Text className="text-sm text-muted">
          {auto
            ? AUTO_TEXT[schedule.frequency]
            : `A fixed amount every day, like ${formatMoney(30000, currency)}/day — simple and strict.`}
        </Text>
      </View>

      {!auto && (
        <View className="gap-2">
          <Text className="text-sm font-semibold uppercase tracking-wide text-muted">
            Daily budget
          </Text>
          <Host matchContents={{ vertical: true }} style={{ width: '100%' }}>
            <TextInput
              defaultValue={text}
              onChangeText={(t) => {
                setText(t);
                setError(null);
              }}
              keyboardType="decimal-pad"
              style={{ backgroundColor: colors.field, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, width: '100%' }}
              textStyle={{ fontSize: 28, fontWeight: '700', color: colors.text }}
            />
          </Host>
        </View>
      )}

      {error && <Text className="text-sm text-expense">{error}</Text>}

      <AppButton label="Save" onPress={save} />
    </ScrollView>
  );
}
