import { Host, TextInput, type TextInputRef } from '@expo/ui';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { Icon } from '@/components/icon';
import { listExpenseCategoriesByUse, listNoteHistory } from '@/db/daily-repo';
import { createTransaction, listCategories } from '@/db/repo';
import { notifyDataChanged, useQuery } from '@/db/store';
import type { TxType } from '@/db/types';
import { parseQuickLog } from '@/domain/quick-parse';
import { useCurrency } from '@/hooks/use-currency';
import { categoryStyle } from '@/lib/category-style';
import { toISODate } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { TYPE_COLOR, usePalette } from '@/lib/palette';
import { AppButton } from '@/components/button';
import { afterIncomeLogged } from '@/pay/after-income';
import { useSaveGuard } from '@/hooks/use-save-guard';

/** Saving is done from the Savings tab (pots & goals) — the + sheet is just for money in and out. */
const TYPES: { type: TxType; label: string; action: string; done: string; placeholder: string }[] = [
  { type: 'expense', label: 'Spend', action: 'Spend', done: 'spent', placeholder: 'tea 30' },
  { type: 'income', label: 'Income', action: 'Add', done: 'added', placeholder: 'freelance 5000' },
];

/** The quick-add sheet behind the floating + button. */
export default function QuickLogScreen() {
  const { busy, guard } = useSaveGuard();
  const db = useSQLiteContext();
  const currency = useCurrency();
  const colors = usePalette();
  const inputRef = useRef<TextInputRef>(null);

  const [type, setType] = useState<TxType>('expense');
  const { data: spendCats } = useQuery('categories:byUse', listExpenseCategoriesByUse);
  const { data: incomeCats } = useQuery('categories:income', (d) => listCategories(d, 'income'));
  const { data: history } = useQuery('noteHistory', listNoteHistory);
  const categories = type === 'expense' ? spendCats : incomeCats;

  const [text, setText] = useState('');
  const [pickedId, setPickedId] = useState<number | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const parsed = parseQuickLog(text, type === 'expense' ? (history ?? []) : []);
  const guessed =
    categories?.find((c) => c.name === parsed.categoryName) ??
    categories?.find((c) => parsed.note && c.name.toLowerCase() === parsed.note.toLowerCase());
  const category = categories?.find((c) => c.id === pickedId) ?? guessed ?? categories?.[0];
  const canSave = parsed.amount !== null && category != null;
  const color = TYPE_COLOR[type];
  const meta = TYPES.find((t) => t.type === type)!;

  const saveOnce = guard(save);

  async function save(addAnother: boolean) {
    if (!canSave || !category || parsed.amount === null) return;
    const date = toISODate(new Date());
    const id = await createTransaction(db, {
      type,
      category_id: category.id,
      amount: parsed.amount,
      note: parsed.note,
      date,
    });
    notifyDataChanged();
    if (type === 'income') afterIncomeLogged(db, { id, amount: parsed.amount, date });
    if (addAnother) {
      setSaved(`${parsed.note || category.name} · ${formatMoney(parsed.amount, currency)} ${meta.done}`);
      setText('');
      setPickedId(null);
      inputRef.current?.clear();
      inputRef.current?.focus();
    } else {
      router.back();
    }
  }

  const style = category ? categoryStyle(category.name, type) : null;

  return (
    <ScrollView
      className="flex-1 bg-white dark:bg-neutral-950"
      contentContainerClassName="gap-5 px-5 pb-10 pt-6"
      keyboardShouldPersistTaps="handled">
      {/* Type switch */}
      <View className="flex-row rounded-2xl bg-canvas p-1 dark:bg-neutral-900">
        {TYPES.map((t) => {
          const on = t.type === type;
          return (
            <Pressable
              key={t.type}
              onPress={() => {
                setType(t.type);
                setPickedId(null);
              }}
              className={`flex-1 items-center rounded-xl py-2.5 ${on ? 'bg-white dark:bg-neutral-800' : ''}`}
              style={on ? { boxShadow: '0px 1px 4px rgba(24,24,27,0.08)' } : undefined}>
              <Text className="text-sm font-semibold" style={{ color: on ? TYPE_COLOR[t.type] : colors.textMuted }}>
                {t.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View className="gap-2">
        <Host matchContents={{ vertical: true }} style={{ width: '100%' }}>
          <TextInput
            ref={inputRef}
            autoFocus
            placeholder={meta.placeholder}
            onChangeText={(t) => {
              setText(t);
              setSaved(null);
            }}
            onSubmitEditing={() => saveOnce(false)}
            returnKeyType="done"
            autoCapitalize="none"
            autoCorrect={false}
            style={{ backgroundColor: colors.background, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 16, width: '100%' }}
            textStyle={{ fontSize: 24, fontWeight: '600', color: colors.text }}
            placeholderTextColor={colors.textMuted}
          />
        </Host>
        <Text className="text-sm text-muted">What and how much — like “lunch 120” or “1.2k groceries”.</Text>
      </View>

      {/* Live preview */}
      <View className="flex-row items-center gap-3">
        {style && (
          <View className="h-12 w-12 items-center justify-center rounded-2xl" style={{ backgroundColor: `${style.color}1a` }}>
            <Icon name={style.icon} size={24} color={style.color} />
          </View>
        )}
        <View className="flex-1">
          <Text className="text-lg font-semibold text-ink dark:text-neutral-50" numberOfLines={1}>
            {parsed.note || category?.name || '—'}
          </Text>
          <Text className="text-sm text-muted">{parsed.note ? category?.name : 'Category'}</Text>
        </View>
        <Text className="text-2xl font-bold tabular-nums" style={{ color: parsed.amount ? color : colors.textMuted }}>
          {formatMoney(parsed.amount ?? 0, currency)}
        </Text>
      </View>

      <View className="flex-row flex-wrap gap-2">
        {categories?.map((c) => {
          const selected = c.id === category?.id;
          const cs = categoryStyle(c.name, type);
          return (
            <Pressable
              key={c.id}
              onPress={() => setPickedId(c.id)}
              className={`flex-row items-center gap-1.5 rounded-full border px-3 py-2 ${
                selected ? 'border-brand bg-brand-soft dark:bg-brand/30' : 'border-neutral-200 dark:border-neutral-800'
              }`}>
              <Icon name={cs.icon} size={16} color={selected ? colors.brand : cs.color} />
              <Text className={`text-sm font-medium ${selected ? 'text-brand' : 'text-ink dark:text-neutral-200'}`}>
                {c.name}
              </Text>
            </Pressable>
          );
        })}
      </View>


      {saved && <Text className="text-sm font-medium text-income">✓ {saved}</Text>}

      <AppButton label={parsed.amount ? `${meta.action} ${formatMoney(parsed.amount, currency)}` : meta.action} disabled={!canSave} busy={busy} onPress={() => saveOnce(false)} />
      <View className="flex-row justify-between">
        <Pressable hitSlop={8} onPress={() => save(true)} disabled={!canSave}>
          <Text className={`text-sm font-semibold ${canSave ? 'text-brand' : 'text-muted'}`}>{meta.action} & add another</Text>
        </Pressable>
        <Pressable hitSlop={8} onPress={() => router.replace({ pathname: '/transaction', params: { type } })}>
          <Text className="text-sm font-semibold text-brand">More details →</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}
