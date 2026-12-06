import { Host, TextInput } from '@expo/ui';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { getGoal } from '@/db/goals-repo';
import { createTransaction, listCategories } from '@/db/repo';
import { notifyDataChanged, useQuery } from '@/db/store';
import { goalProgress } from '@/domain/planning';
import { useCurrency } from '@/hooks/use-currency';
import { toISODate } from '@/lib/dates';
import { formatMoney, parseMoney } from '@/lib/money';
import { usePalette } from '@/lib/palette';
import { AppButton } from '@/components/button';
import { PotPicker } from '@/components/pot-picker';
import { useSaveGuard } from '@/hooks/use-save-guard';

/** Quick "+ Add savings" to a goal: records a Savings transaction linked to it. */
export default function GoalAddScreen() {
  const { busy, guard } = useSaveGuard();
  const { id } = useLocalSearchParams<{ id: string }>();
  const db = useSQLiteContext();
  const currency = useCurrency();
  const colors = usePalette();
  const { data: goal } = useQuery(`goal:${id}`, (d) => getGoal(d, Number(id)));
  const { data: cats } = useQuery('categories:saving', (d) => listCategories(d, 'saving'));

  const [amountText, setAmountText] = useState('');
  const [catId, setCatId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [potId, setPotId] = useState<number | null>(null);

  if (!goal || !cats) return null;
  const today = toISODate(new Date());
  const p = goalProgress(goal.target, goal.saved, goal.target_date, today);
  const category = cats.find((c) => c.id === catId) ?? cats.find((c) => c.name === 'Goal') ?? cats[0];
  const amount = parseMoney(amountText);

  const saveOnce = guard(save);

  async function save() {
    if (!amount) return setError('Enter how much you’re putting aside.');
    await createTransaction(db, {
      type: 'saving',
      category_id: category.id,
      amount,
      note: goal!.name,
      date: today,
      goal_id: goal!.id,
      pot_id: potId,
    });
    notifyDataChanged();
    router.back();
  }

  return (
    <>
      <Stack.Screen options={{ title: `${goal.emoji} ${goal.name}` }} />
      <ScrollView
        className="flex-1 bg-canvas dark:bg-neutral-950"
        contentContainerClassName="gap-5 p-5 pb-16"
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets>
        <Text className="text-base text-muted">
          {formatMoney(goal.saved, currency)} saved · {formatMoney(p.remaining, currency)} to go
        </Text>

        <Host matchContents={{ vertical: true }} style={{ width: '100%' }}>
          <TextInput
            autoFocus
            defaultValue=""
            onChangeText={(t) => {
              setAmountText(t);
              setError(null);
            }}
            placeholder="Amount"
            keyboardType="decimal-pad"
            style={{ backgroundColor: colors.field, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, width: '100%' }}
            textStyle={{ fontSize: 28, fontWeight: '700', color: '#2563eb' }}
            placeholderTextColor={colors.textMuted}
          />
        </Host>
        {p.perMonth && (
          <Text className="text-sm text-muted">
            Put aside {formatMoney(p.perMonth, currency)} this month to stay on track.
          </Text>
        )}

        <View className="gap-2">
          <Text className="text-sm font-semibold uppercase tracking-wide text-muted">Saved as</Text>
          <View className="flex-row flex-wrap gap-2">
            {cats.map((c) => (
              <Pressable
                key={c.id}
                onPress={() => setCatId(c.id)}
                className={`rounded-full px-4 py-2 ${c.id === category.id ? 'bg-brand' : 'bg-white dark:bg-neutral-800'}`}>
                <Text className={`text-sm font-medium ${c.id === category.id ? 'text-white' : 'text-neutral-800 dark:text-neutral-200'}`}>
                  {c.name}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        <PotPicker value={potId} onChange={setPotId} />

        {error && <Text className="text-sm text-expense">{error}</Text>}

        <AppButton color="#2563eb" label={amount ? `Add ${formatMoney(amount, currency)}` : 'Add savings'} busy={busy} onPress={saveOnce} />
      </ScrollView>
    </>
  );
}
