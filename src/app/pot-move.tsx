import { Host, TextInput } from '@expo/ui';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';

import { AppButton } from '@/components/button';
import { Chip } from '@/components/chip';
import { addPotMove, getPot, listPots } from '@/db/pots-repo';
import { listExpenseCategoriesByUse } from '@/db/daily-repo';
import { createTransaction, listCategories } from '@/db/repo';
import { notifyDataChanged, useQuery } from '@/db/store';
import { useCurrency } from '@/hooks/use-currency';
import { toISODate } from '@/lib/dates';
import { formatMoney, parseMoney } from '@/lib/money';
import { usePalette } from '@/lib/palette';

type Mode = 'add' | 'withdraw' | 'spend' | 'transfer' | 'set';

const TITLES: Record<Mode, string> = {
  add: 'Add money',
  withdraw: 'Withdraw',
  spend: 'Spend from this account',
  transfer: 'Move to another account',
  set: 'Correct balance',
};

/** Add to, withdraw from, transfer out of, or correct a savings pot. */
export default function PotMoveScreen() {
  const { id, mode = 'add' } = useLocalSearchParams<{ id: string; mode?: Mode }>();
  const db = useSQLiteContext();
  const currency = useCurrency();
  const colors = usePalette();
  const { data: pot } = useQuery(`pot:${id}`, (d) => getPot(d, Number(id)));
  const { data: pots } = useQuery('pots', (d) => listPots(d));
  const { data: categories } = useQuery('categories:saving', (d) => listCategories(d, 'saving'));
  const { data: spendCats } = useQuery('categories:byUse', listExpenseCategoriesByUse);
  const [spendCatId, setSpendCatId] = useState<number | null>(null);
  const [note, setNote] = useState('');

  const [amountText, setAmountText] = useState('');
  const [toPot, setToPot] = useState<number | null>(null);
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!pot || !pots || !categories || !spendCats) return null;
  const amount = parseMoney(amountText);
  const balance = pot.summary.balance;
  const others = pots.filter((p) => p.id !== pot.id);
  const category = categoryId ?? categories[0]?.id ?? null;
  const spendCategory = spendCatId ?? spendCats[0]?.id ?? null;
  const fmt = (m: number) => formatMoney(m, currency);

  async function save() {
    const today = toISODate(new Date());
    if (mode === 'set') {
      if (amount === null && amountText.trim() !== '0') return setError('Enter the balance your bank or app shows.');
      await addPotMove(db, { kind: 'set', pot_id: pot!.id, amount: amount ?? 0, date: today });
    } else {
      if (!amount) return setError('Enter an amount.');
      if ((mode === 'withdraw' || mode === 'spend' || mode === 'transfer') && amount > balance) {
        return setError(`There’s only ${fmt(balance)} in ${pot!.name}.`);
      }
      if (mode === 'add') {
        if (category === null) return setError('Add a savings category first.');
        await createTransaction(db, { type: 'saving', category_id: category, amount, note: '', date: today, pot_id: pot!.id });
      } else if (mode === 'spend') {
        if (spendCategory === null) return setError('Add a spending category first.');
        // A normal spend (counts in today's budget & Needs/Wants), paid from this account.
        await createTransaction(db, {
          type: 'expense',
          category_id: spendCategory,
          amount,
          note: note.trim(),
          date: today,
          pot_id: pot!.id,
        });
      } else if (mode === 'withdraw') {
        await addPotMove(db, { kind: 'withdraw', pot_id: pot!.id, amount, date: today });
      } else {
        if (toPot === null) return setError('Choose where to move it.');
        await addPotMove(db, { kind: 'transfer', pot_id: pot!.id, to_pot_id: toPot, amount, date: today });
      }
    }
    notifyDataChanged();
    router.back();
  }

  const hint: Record<Mode, string> = {
    add: `Puts money aside into ${pot.emoji} ${pot.name}. It counts as savings this month.`,
    withdraw: `Takes money out of ${pot.emoji} ${pot.name} back to your spending money. It isn’t counted as income.`,
    spend: `Pay for something straight from ${pot.emoji} ${pot.name}. It counts as a spend today and comes out of this account.`,
    transfer: `Moves money from ${pot.emoji} ${pot.name} to another pot. Your total savings stay the same.`,
    set: `Vault thinks ${pot.emoji} ${pot.name} has ${fmt(balance)}. Type what your bank or app really shows — interest and anything you missed get fixed.`,
  };

  return (
    <>
      <Stack.Screen options={{ title: TITLES[mode] }} />
      <ScrollView className="flex-1 bg-canvas" contentContainerClassName="gap-5 p-5 pb-16" keyboardShouldPersistTaps="handled">
        <Text className="text-base leading-6 text-muted">{hint[mode]}</Text>

        <Host matchContents={{ vertical: true }} style={{ width: '100%' }}>
          <TextInput
            autoFocus
            defaultValue=""
            onChangeText={(t) => {
              setAmountText(t);
              setError(null);
            }}
            placeholder={mode === 'set' ? 'Real balance' : 'Amount'}
            keyboardType="decimal-pad"
            style={{ backgroundColor: colors.field, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, width: '100%' }}
            textStyle={{ fontSize: 28, fontWeight: '700', color: '#2563eb' }}
            placeholderTextColor={colors.textMuted}
          />
        </Host>

        {(mode === 'withdraw' || mode === 'spend' || mode === 'transfer') && (
          <Text className="-mt-3 text-sm text-muted">Available: {fmt(balance)}</Text>
        )}

        {mode === 'add' && categories.length > 1 && (
          <View className="gap-2">
            <Text className="text-sm font-semibold uppercase tracking-wide text-muted">Category</Text>
            <View className="flex-row flex-wrap gap-2">
              {categories.map((c) => (
                <Chip key={c.id} label={c.name} selected={category === c.id} onPress={() => setCategoryId(c.id)} />
              ))}
            </View>
          </View>
        )}

        {mode === 'spend' && (
          <>
            <Host matchContents={{ vertical: true }} style={{ width: '100%' }}>
              <TextInput
                defaultValue=""
                onChangeText={setNote}
                placeholder="What for? (optional)"
                style={{ backgroundColor: colors.field, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, width: '100%' }}
                textStyle={{ fontSize: 16, color: colors.text }}
                placeholderTextColor={colors.textMuted}
              />
            </Host>
            <View className="gap-2">
              <Text className="text-sm font-semibold uppercase tracking-wide text-muted">Category</Text>
              <View className="flex-row flex-wrap gap-2">
                {spendCats.map((c) => (
                  <Chip key={c.id} label={c.name} selected={spendCategory === c.id} onPress={() => setSpendCatId(c.id)} />
                ))}
              </View>
            </View>
          </>
        )}

        {mode === 'transfer' && (
          <View className="gap-2">
            <Text className="text-sm font-semibold uppercase tracking-wide text-muted">Move to</Text>
            {others.length === 0 ? (
              <Text className="text-sm text-muted">Create another account first.</Text>
            ) : (
              <View className="flex-row flex-wrap gap-2">
                {others.map((p) => (
                  <Chip key={p.id} label={`${p.emoji} ${p.name}`} selected={toPot === p.id} onPress={() => setToPot(p.id)} />
                ))}
              </View>
            )}
          </View>
        )}

        {error && <Text className="text-sm text-expense">{error}</Text>}

        <AppButton
          color={mode === 'withdraw' ? '#16a34a' : mode === 'spend' ? '#e11d48' : '#2563eb'}
          label={
            mode === 'set'
              ? 'Save balance'
              : amount
                ? `${mode === 'transfer' ? 'Move' : mode === 'spend' ? 'Spend' : TITLES[mode]} ${fmt(amount)}`
                : TITLES[mode]
          }
          onPress={save}
        />
      </ScrollView>
    </>
  );
}
