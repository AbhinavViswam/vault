import { Host, Picker, TextInput } from '@expo/ui';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { getBill, removeBill, saveBill, type BillWithCategory } from '@/db/bills-repo';
import { listCategories } from '@/db/repo';
import { notifyDataChanged, useQuery } from '@/db/store';
import type { Category } from '@/db/types';
import { ordinal } from '@/lib/dates';
import { minorToInput, parseMoney } from '@/lib/money';
import { usePalette } from '@/lib/palette';
import { showAlert } from '@/components/alert';
import { AppButton } from '@/components/button';
import { useSaveGuard } from '@/hooks/use-save-guard';
import { RemovedNotice } from '@/components/removed-notice';

const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);

export default function BillScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const billId = id ? Number(id) : undefined;
  const { data: bill } = useQuery(`bill:${billId ?? 'new'}`, (db) =>
    billId ? getBill(db, billId) : Promise.resolve(null)
  );
  const { data: categories } = useQuery('categories:expense', (db) => listCategories(db, 'expense'));

  return (
    <>
      <Stack.Screen options={{ title: billId ? 'Edit bill' : 'New bill' }} />
      {billId && bill === null && <RemovedNotice what="This bill" />}
      {bill !== undefined && !(billId && bill === null) && categories && <BillForm bill={bill} categories={categories} />}
    </>
  );
}

function BillForm({ bill, categories }: { bill: BillWithCategory | null; categories: Category[] }) {
  const { busy, guard } = useSaveGuard();
  const db = useSQLiteContext();
  const colors = usePalette();
  const [name, setName] = useState(bill?.name ?? '');
  const [amountText, setAmountText] = useState(bill ? minorToInput(bill.amount) : '');
  const [dueDay, setDueDay] = useState(bill?.due_day ?? 1);
  const [categoryId, setCategoryId] = useState(
    bill?.category_id ?? categories.find((c) => c.name === 'Bills')?.id ?? categories[0]?.id
  );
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
    const amount = parseMoney(amountText);
    if (!name.trim()) return setError('Give the bill a name, like “Rent”.');
    if (!amount) return setError('Enter the amount.');
    if (!categoryId) return setError('Pick a category.');
    await saveBill(db, { name: name.trim(), amount, category_id: categoryId, due_day: dueDay }, bill?.id);
    notifyDataChanged();
    router.back();
  }

  function remove() {
    if (!bill) return;
    showAlert(`Stop tracking ${bill.name}?`, 'Past payments stay in your history.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          await removeBill(db, bill.id);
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
      <Field label="Name">
        <Host matchContents={{ vertical: true }} style={{ width: '100%' }}>
          <TextInput
            defaultValue={name}
            onChangeText={setName}
            placeholder="Rent, Phone EMI, Recharge…"
            autoFocus={!bill}
            autoCapitalize="words"
            style={field}
            textStyle={{ fontSize: 18, color: colors.text }}
            placeholderTextColor={colors.textMuted}
          />
        </Host>
      </Field>

      <Field label="Amount each month">
        <Host matchContents={{ vertical: true }} style={{ width: '100%' }}>
          <TextInput
            defaultValue={amountText}
            onChangeText={setAmountText}
            placeholder="9000"
            keyboardType="decimal-pad"
            style={field}
            textStyle={{ fontSize: 24, fontWeight: '700', color: colors.text }}
            placeholderTextColor={colors.textMuted}
          />
        </Host>
      </Field>

      <Field label="Due on">
        <Host matchContents style={{ alignSelf: 'flex-start' }} seedColor={colors.brand}>
          <Picker selectedValue={dueDay} onValueChange={setDueDay}>
            {DAYS.map((d) => (
              <Picker.Item key={d} label={`${ordinal(d)} of every month`} value={d} />
            ))}
          </Picker>
        </Host>
      </Field>

      <Field label="Category">
        <View className="flex-row flex-wrap gap-2">
          {categories.map((c) => (
            <Pressable
              key={c.id}
              onPress={() => setCategoryId(c.id)}
              className={`rounded-full px-4 py-2 ${c.id === categoryId ? 'bg-brand' : 'bg-white dark:bg-neutral-800'}`}>
              <Text
                className={`text-sm font-medium ${c.id === categoryId ? 'text-white' : 'text-neutral-800 dark:text-neutral-200'}`}>
                {c.name}
              </Text>
            </Pressable>
          ))}
        </View>
      </Field>

      {error && <Text className="text-sm text-expense">{error}</Text>}

      <AppButton label={bill ? 'Save' : 'Add bill'} busy={busy} onPress={saveOnce} />
      {bill && (
        <AppButton color="#e11d48" variant="text" label="Stop tracking this bill" onPress={remove} />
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
