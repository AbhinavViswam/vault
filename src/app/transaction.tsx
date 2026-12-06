import { Host, TextInput } from '@expo/ui';
import { DateTimePicker } from '@expo/ui/community/datetime-picker';
import { SegmentedControl } from '@expo/ui/community/segmented-control';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import {
  createTransaction,
  deleteTransaction,
  getTransaction,
  linkedInvestment,
  listCategories,
  updateTransaction,
} from '@/db/repo';
import { listGoals, type GoalWithSaved } from '@/db/goals-repo';
import { notifyDataChanged, useQuery } from '@/db/store';
import {
  TX_TYPES,
  TX_TYPE_LABEL,
  type Category,
  type TransactionWithCategory,
  type TxType,
} from '@/db/types';
import { fromISODate, toISODate } from '@/lib/dates';
import { minorToInput, parseMoney } from '@/lib/money';
import { TYPE_CLASSES, TYPE_COLOR, usePalette } from '@/lib/palette';
import { showAlert } from '@/components/alert';
import { AppButton } from '@/components/button';
import { PotPicker } from '@/components/pot-picker';
import { afterIncomeLogged } from '@/pay/after-income';
import { useSaveGuard } from '@/hooks/use-save-guard';
import { RemovedNotice } from '@/components/removed-notice';

export default function TransactionScreen() {
  const params = useLocalSearchParams<{ id?: string; type?: TxType; amount?: string }>();
  const id = params.id ? Number(params.id) : undefined;

  const { data: existing } = useQuery(`tx:${id ?? 'new'}`, (db) =>
    id ? getTransaction(db, id) : Promise.resolve(null)
  );
  const { data: categories } = useQuery('categories:all', (db) => listCategories(db));
  const { data: goals } = useQuery('goals', listGoals);
  const { data: linked } = useQuery(`tx-linked:${id ?? 'new'}`, (db) =>
    id ? linkedInvestment(db, id) : Promise.resolve(null)
  );

  const title = id ? 'Edit transaction' : 'New transaction';
  // Wait for data so uncontrolled native inputs get the right initial values.
  const ready = categories !== undefined && existing !== undefined && goals !== undefined && linked !== undefined;

  return (
    <>
      <Stack.Screen options={{ title }} />
      {ready && id && existing === null && <RemovedNotice what="This entry" />}
      {ready && linked && <LinkedNotice investment={linked} />}
      {ready && !linked && !(id && existing === null) && (
        <TransactionForm
          existing={existing}
          goals={goals}
          categories={categories}
          initialType={existing?.type ?? params.type ?? 'expense'}
          initialAmount={params.amount}
        />
      )}
    </>
  );
}

/** Savings entries created by an investment are changed from that investment, never here. */
function LinkedNotice({ investment }: { investment: { id: number; name: string } }) {
  return (
    <View className="flex-1 gap-4 bg-canvas p-5">
      <Text className="text-base leading-6 text-ink dark:text-neutral-100">
        This savings entry belongs to {investment.name}. Change or remove it from the investment, so your
        totals stay right.
      </Text>
      <AppButton
        label={`Open ${investment.name}`}
        onPress={() => router.replace({ pathname: '/investment', params: { id: String(investment.id) } })}
      />
    </View>
  );
}

function TransactionForm({
  existing,
  categories,
  goals,
  initialType,
  initialAmount,
}: {
  existing: TransactionWithCategory | null;
  categories: Category[];
  goals: GoalWithSaved[];
  initialType: TxType;
  /** Pre-filled amount (in rupees) for a new entry, e.g. from the "save part of your pay" prompt. */
  initialAmount?: string;
}) {
  const db = useSQLiteContext();
  const colors = usePalette();

  const [type, setType] = useState<TxType>(initialType);
  const [goalId, setGoalId] = useState<number | null>(existing?.goal_id ?? null);
  const [potId, setPotId] = useState<number | null>(existing?.pot_id ?? null);
  const [categoryId, setCategoryId] = useState<number | undefined>(existing?.category_id);
  const [amountText, setAmountText] = useState(existing ? minorToInput(existing.amount) : (initialAmount ?? ''));
  const [note, setNote] = useState(existing?.note ?? '');
  const [date, setDate] = useState(existing?.date ?? toISODate(new Date()));
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { busy: saving, guard } = useSaveGuard();

  const typeCategories = categories.filter((c) => c.type === type);
  const selectedCategory = typeCategories.find((c) => c.id === categoryId) ?? typeCategories[0];

  const saveOnce = guard(save);

  async function save() {
    const amount = parseMoney(amountText);
    if (amount === null) return setError('Enter an amount greater than 0.');
    if (!selectedCategory) return setError('Pick a category.');
    try {
      const input = {
        type,
        category_id: selectedCategory.id,
        amount,
        note: note.trim(),
        date,
        goal_id: goalId,
        pot_id: type === 'saving' || type === 'expense' ? potId : null,
      };
      let newId: number | null = null;
      if (existing) await updateTransaction(db, existing.id, input);
      else newId = await createTransaction(db, input);
      notifyDataChanged();
      router.back();
      if (newId !== null && type === 'income') afterIncomeLogged(db, { id: newId, amount, date });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  function confirmDelete() {
    if (!existing) return;
    showAlert('Delete transaction?', 'This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteTransaction(db, existing.id);
          notifyDataChanged();
          router.back();
        },
      },
    ]);
  }

  const fieldStyle = {
    backgroundColor: colors.field,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    width: '100%' as const,
  };

  return (
    <ScrollView
      className="flex-1 bg-canvas dark:bg-neutral-950"
      contentContainerClassName="gap-5 p-5 pb-16"
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets>
      <SegmentedControl
        values={TX_TYPES.map((t) => TX_TYPE_LABEL[t])}
        selectedIndex={TX_TYPES.indexOf(type)}
        tintColor={TYPE_COLOR[type]}
        onChange={(e) => {
          setType(TX_TYPES[e.nativeEvent.selectedSegmentIndex]);
          setCategoryId(undefined);
          // A new type means a new meaning (deposit vs. spend) — never carry the old account/goal over.
          setPotId(null);
          setGoalId(null);
        }}
      />

      <Field label="Amount">
        <Host matchContents={{ vertical: true }} style={{ width: '100%' }}>
          <TextInput
            defaultValue={amountText}
            onChangeText={(t) => {
              setAmountText(t);
              setError(null);
            }}
            placeholder="0.00"
            keyboardType="decimal-pad"
            autoFocus={!existing}
            style={fieldStyle}
            textStyle={{ fontSize: 28, fontWeight: '700', color: TYPE_COLOR[type] }}
            placeholderTextColor={colors.textMuted}
          />
        </Host>
      </Field>

      <Field label="Category">
        <View className="flex-row flex-wrap gap-2">
          {typeCategories.map((c) => {
            const selected = c.id === selectedCategory?.id;
            return (
              <Pressable
                key={c.id}
                onPress={() => setCategoryId(c.id)}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                className={`rounded-full px-4 py-2 ${
                  selected ? TYPE_CLASSES[type].bg : 'bg-white dark:bg-neutral-800'
                }`}>
                <Text
                  className={`text-sm font-medium ${
                    selected ? 'text-white' : 'text-neutral-800 dark:text-neutral-200'
                  }`}>
                  {c.name}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </Field>

      {type === 'saving' && goals.length > 0 && (
        <Field label="Towards a goal">
          <View className="flex-row flex-wrap gap-2">
            {[null, ...goals].map((g) => {
              const selected = (g?.id ?? null) === goalId;
              return (
                <Pressable
                  key={g?.id ?? 'none'}
                  onPress={() => setGoalId(g?.id ?? null)}
                  className={`rounded-full px-4 py-2 ${selected ? 'bg-saving' : 'bg-white dark:bg-neutral-800'}`}>
                  <Text
                    className={`text-sm font-medium ${selected ? 'text-white' : 'text-neutral-800 dark:text-neutral-200'}`}>
                    {g ? `${g.emoji} ${g.name}` : 'No goal'}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </Field>
      )}

      {type === 'saving' && <PotPicker value={potId} onChange={setPotId} />}
      {/* Only for spends that were paid from a savings account — normal spends stay uncluttered. */}
      {type === 'expense' && existing?.type === 'expense' && existing.pot_id !== null && (
        <PotPicker mode="expense" value={potId} onChange={setPotId} />
      )}

      <Field label="Date">
        <Pressable
          onPress={() => setShowDatePicker(true)}
          className="rounded-2xl bg-white px-4 py-3.5 dark:bg-neutral-800">
          <Text className="text-base text-ink dark:text-neutral-50">
            {fromISODate(date).toLocaleDateString(undefined, { dateStyle: 'medium' })}
          </Text>
        </Pressable>
        {/* On Android this opens as a Material dialog while mounted. */}
        {showDatePicker && (
          <DateTimePicker
            value={fromISODate(date)}
            maximumDate={new Date()}
            accentColor={colors.brand}
            onValueChange={(_, d) => {
              setShowDatePicker(false);
              setDate(toISODate(d));
            }}
            onDismiss={() => setShowDatePicker(false)}
          />
        )}
      </Field>

      <Field label="Note">
        <Host matchContents={{ vertical: true }} style={{ width: '100%' }}>
          <TextInput
            defaultValue={note}
            onChangeText={setNote}
            placeholder="Optional"
            maxLength={200}
            style={fieldStyle}
            textStyle={{ fontSize: 16, color: colors.text }}
            placeholderTextColor={colors.textMuted}
          />
        </Host>
      </Field>

      {error && <Text className="text-sm text-expense">{error}</Text>}

      <AppButton
        color={TYPE_COLOR[type]}
        label={existing ? 'Save changes' : `Add ${TX_TYPE_LABEL[type].toLowerCase()}`}
        busy={saving}
        onPress={saveOnce}
      />
      {existing && <AppButton variant="text" color="#e11d48" label="Delete" onPress={confirmDelete} />}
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
