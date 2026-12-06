import { Host, TextInput } from '@expo/ui';
import { DateTimePicker } from '@expo/ui/community/datetime-picker';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { archiveGoal, getGoal, saveGoal, type GoalWithSaved } from '@/db/goals-repo';
import { notifyDataChanged, useQuery } from '@/db/store';
import { fromISODate, toISODate } from '@/lib/dates';
import { formatMoney, minorToInput, parseMoney } from '@/lib/money';
import { usePalette } from '@/lib/palette';
import { useCurrency } from '@/hooks/use-currency';
import { showAlert } from '@/components/alert';
import { AppButton } from '@/components/button';
import { useSaveGuard } from '@/hooks/use-save-guard';
import { RemovedNotice } from '@/components/removed-notice';

const EMOJIS = ['🎯', '🏖️', '✈️', '🏍️', '🚗', '📱', '💻', '🏠', '💍', '🎓', '🛡️', '🎁'];

export default function GoalScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const goalId = id ? Number(id) : undefined;
  const { data: goal } = useQuery(`goal:${goalId ?? 'new'}`, (db) =>
    goalId ? getGoal(db, goalId) : Promise.resolve(null)
  );
  return (
    <>
      <Stack.Screen options={{ title: goalId ? 'Edit goal' : 'New goal' }} />
      {goalId && goal === null && <RemovedNotice what="This goal" />}
      {goal !== undefined && !(goalId && goal === null) && <GoalForm goal={goal} />}
    </>
  );
}

function GoalForm({ goal }: { goal: GoalWithSaved | null }) {
  const { busy, guard } = useSaveGuard();
  const db = useSQLiteContext();
  const colors = usePalette();
  const currency = useCurrency();
  const [name, setName] = useState(goal?.name ?? '');
  const [targetText, setTargetText] = useState(goal ? minorToInput(goal.target) : '');
  const [emoji, setEmoji] = useState(goal?.emoji ?? '🎯');
  const [targetDate, setTargetDate] = useState<string | null>(goal?.target_date ?? null);
  const [pickingDate, setPickingDate] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const field = {
    backgroundColor: colors.field,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    width: '100%' as const,
  };

  const saveOnce = guard(save);

  async function save() {
    const target = parseMoney(targetText);
    if (!name.trim()) return setError('Name your goal, like “Goa trip”.');
    if (!target) return setError('Enter a target amount.');
    await saveGoal(db, { name: name.trim(), target, target_date: targetDate, emoji }, goal?.id);
    notifyDataChanged();
    router.back();
  }

  function archive() {
    if (!goal) return;
    showAlert(`Remove “${goal.name}”?`, `The ${formatMoney(goal.saved, currency)} you saved stays in your savings history.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          await archiveGoal(db, goal.id);
          notifyDataChanged();
          router.back();
        },
      },
    ]);
  }

  return (
    <ScrollView
      className="flex-1 bg-canvas dark:bg-neutral-950"
      contentContainerClassName="gap-5 p-5 pb-16"
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets>
      <Field label="Icon">
        <View className="flex-row flex-wrap gap-2">
          {EMOJIS.map((e) => (
            <Pressable
              key={e}
              onPress={() => setEmoji(e)}
              accessibilityRole="button"
              accessibilityLabel={`Icon ${e}`}
              accessibilityState={{ selected: e === emoji }}
              className={`h-12 w-12 items-center justify-center rounded-2xl ${
                e === emoji ? 'bg-brand-soft border-2 border-brand' : 'bg-white dark:bg-neutral-800'
              }`}>
              <Text className="text-2xl">{e}</Text>
            </Pressable>
          ))}
        </View>
      </Field>

      <Field label="Goal">
        <Host matchContents={{ vertical: true }} style={{ width: '100%' }}>
          <TextInput
            defaultValue={name}
            onChangeText={setName}
            placeholder="Goa trip"
            autoFocus={!goal}
            autoCapitalize="sentences"
            style={field}
            textStyle={{ fontSize: 18, color: colors.text }}
            placeholderTextColor={colors.textMuted}
          />
        </Host>
      </Field>

      <Field label="Target amount">
        <Host matchContents={{ vertical: true }} style={{ width: '100%' }}>
          <TextInput
            defaultValue={targetText}
            onChangeText={setTargetText}
            placeholder="30000"
            keyboardType="decimal-pad"
            style={field}
            textStyle={{ fontSize: 24, fontWeight: '700', color: colors.text }}
            placeholderTextColor={colors.textMuted}
          />
        </Host>
      </Field>

      <Field label="Target date (optional)">
        <View className="flex-row items-center gap-3">
          <Pressable
            onPress={() => setPickingDate(true)}
            className="flex-1 rounded-2xl bg-white px-4 py-3.5 dark:bg-neutral-800">
            <Text className="text-base text-ink dark:text-neutral-50">
              {targetDate
                ? fromISODate(targetDate).toLocaleDateString(undefined, { dateStyle: 'medium' })
                : 'No deadline'}
            </Text>
          </Pressable>
          {targetDate && (
            <Pressable hitSlop={8} onPress={() => setTargetDate(null)}>
              <Text className="text-sm font-medium text-brand">Clear</Text>
            </Pressable>
          )}
        </View>
        {pickingDate && (
          <DateTimePicker
            value={targetDate ? fromISODate(targetDate) : new Date(new Date().getFullYear(), new Date().getMonth() + 6, 1)}
            minimumDate={new Date()}
            accentColor={colors.brand}
            onValueChange={(_, d) => {
              setPickingDate(false);
              setTargetDate(toISODate(d));
            }}
            onDismiss={() => setPickingDate(false)}
          />
        )}
      </Field>

      {error && <Text className="text-sm text-expense">{error}</Text>}

      <AppButton label={goal ? 'Save' : 'Create goal'} busy={busy} onPress={saveOnce} />
      {goal && (
        <>
          <AppButton color="#2563eb" variant="outlined" label="+ Add savings" onPress={() => router.push({ pathname: '/goal-add', params: { id: String(goal.id) } })} />
          <AppButton color="#e11d48" variant="text" label="Remove goal" onPress={archive} />
        </>
      )}
    </ScrollView>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View className="gap-2">
      <Text className="text-sm font-semibold uppercase tracking-wide text-muted">{label}</Text>
      {children}
    </View>
  );
}
