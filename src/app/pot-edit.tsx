import { Host, TextInput } from '@expo/ui';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { showAlert } from '@/components/alert';
import { AppButton } from '@/components/button';
import { Card } from '@/components/card';
import { Chip } from '@/components/chip';
import { returnCreatedPot } from '@/components/pot-picker';
import { ToggleRow } from '@/components/list';
import { addPotMove, closePot, getPot, listPots, savePot, type PotView } from '@/db/pots-repo';
import { notifyDataChanged, useQuery } from '@/db/store';
import { COMPOUNDING_LABEL, formatRate, parseRate, type Compounding } from '@/domain/investments';
import { useCurrency } from '@/hooks/use-currency';
import { toISODate } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { usePalette } from '@/lib/palette';
import { useSaveGuard } from '@/hooks/use-save-guard';
import { RemovedNotice } from '@/components/removed-notice';

const EMOJIS = ['🏦', '💵', '👛', '🐷', '📱', '🏠', '💳', '🪙', '🔒', '🎯'];
const COMPOUNDING_CHOICES: Compounding[] = ['daily', 'monthly', 'quarterly'];
const SUGGESTIONS = ['SBI savings', 'Cash at home', 'Slice', 'Emergency fund', 'Piggy bank'];

/** Create or edit a savings pot. */
export default function PotEditScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data: pot } = useQuery(`pot:${id ?? 'new'}`, (db) => (id ? getPot(db, Number(id)) : Promise.resolve(null)));
  // Editing: wait for the pot; if it doesn't exist, say so.
  if (id && pot === null) return <RemovedNotice what="This account" />;
  if (id && !pot) return null;
  return <PotForm pot={pot ?? null} />;
}

function PotForm({ pot }: { pot: PotView | null }) {
  const { pick } = useLocalSearchParams<{ pick?: string }>();
  const { busy, guard } = useSaveGuard();
  const db = useSQLiteContext();
  const colors = usePalette();
  const [name, setName] = useState(pot?.name ?? '');
  // The native input only reads its starting text — bump this to redraw it with a picked suggestion.
  const [nameKey, setNameKey] = useState(0);
  const [emoji, setEmoji] = useState(pot?.emoji ?? '🏦');
  const [earns, setEarns] = useState((pot?.rate_bp ?? 0) > 0);
  const [rateText, setRateText] = useState(pot && pot.rate_bp > 0 ? formatRate(pot.rate_bp).replace('%', '') : '');
  const [compounding, setCompounding] = useState<Compounding>(pot?.compounding ?? 'quarterly');
  const [error, setError] = useState<string | null>(null);
  const currency = useCurrency();
  const { data: pots } = useQuery('pots', (d) => listPots(d));

  const saveOnce = guard(save);

  async function save() {
    const trimmed = name.trim();
    if (!trimmed) return setError('Give it a name, like “SBI savings” or “Cash at home”.');
    const rate = earns ? parseRate(rateText) : 0;
    if (earns && (rate === null || rate <= 0)) return setError('Enter the interest rate, like 3.5.');
    const newId = await savePot(db, { name: trimmed, emoji, rate_bp: rate ?? 0, compounding }, pot?.id);
    notifyDataChanged();
    if (pot) router.back();
    else if (pick === '1') {
      // Created from a "Which account?" picker: go back to that form with it selected.
      returnCreatedPot(newId);
      router.back();
    } else router.replace({ pathname: '/pot', params: { id: String(newId) } });
  }

  /** Close = hide; history stays so no other balance changes. Money left in it must go somewhere first. */
  function confirmClose() {
    if (!pot) return;
    const p = pot;
    const balance = p.summary.balance;
    const finish = async (withdraw: boolean) => {
      if (withdraw)
        await addPotMove(db, {
          kind: 'withdraw',
          pot_id: p.id,
          amount: balance,
          date: toISODate(new Date()),
          note: 'Account closed',
        });
      await closePot(db, p.id);
      notifyDataChanged();
      router.dismissTo('/goals');
    };
    if (balance <= 0) {
      showAlert(`Close ${p.name}?`, 'It disappears from your lists. Its past entries stay in Activity.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Close account', style: 'destructive', onPress: () => finish(false) },
      ]);
      return;
    }
    const hasOthers = (pots ?? []).some((o) => o.id !== p.id);
    showAlert(
      `${p.name} still has ${formatMoney(balance, currency)}`,
      'Where did it go? Then the account closes. Its past entries stay in Activity.',
      [
        { text: 'To spending money', onPress: () => finish(true) },
        ...(hasOthers
          ? [
              {
                text: 'To another account',
                onPress: () => router.push({ pathname: '/pot-move', params: { id: String(p.id), mode: 'transfer', close: '1' } }),
              },
            ]
          : []),
        { text: 'Cancel', style: 'cancel' as const },
      ],
    );
  }

  const fieldStyle = {
    backgroundColor: colors.field,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    width: '100%' as const,
  };

  return (
    <>
      <Stack.Screen options={{ title: pot ? 'Edit account' : 'New savings account' }} />
      <ScrollView className="flex-1 bg-canvas" contentContainerClassName="gap-5 p-5 pb-16" keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        {!pot && (
          <Text className="text-base leading-6 text-muted">
            Where your savings sit — a bank account, cash at home, a wallet app.
          </Text>
        )}

        <View className="gap-2">
          <Text className="text-sm font-semibold uppercase tracking-wide text-muted">Name</Text>
          <Host matchContents={{ vertical: true }} style={{ width: '100%' }}>
            <TextInput
              key={nameKey}
              defaultValue={name}
              onChangeText={(t) => {
                setName(t);
                setError(null);
              }}
              placeholder="SBI savings"
              style={fieldStyle}
              textStyle={{ fontSize: 18, color: colors.text }}
              placeholderTextColor={colors.textMuted}
            />
          </Host>
          {!pot && !name && (
            <View className="flex-row flex-wrap gap-2">
              {SUGGESTIONS.map((s) => (
                <Chip
                  key={s}
                  label={s}
                  selected={false}
                  onPress={() => {
                    setName(s);
                    setNameKey((k) => k + 1);
                  }}
                />
              ))}
            </View>
          )}
        </View>

        <View className="gap-2">
          <Text className="text-sm font-semibold uppercase tracking-wide text-muted">Icon</Text>
          <View className="flex-row flex-wrap gap-2">
            {EMOJIS.map((e) => (
              <Pressable
                key={e}
                onPress={() => setEmoji(e)}
                accessibilityRole="button"
                accessibilityLabel={`Icon ${e}`}
                accessibilityState={{ selected: emoji === e }}
                className={`h-12 w-12 items-center justify-center rounded-2xl ${emoji === e ? 'border-2 border-brand bg-brand-soft' : 'bg-white dark:bg-neutral-800'}`}>
                <Text className="text-2xl">{e}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View className="gap-2">
          <Card className="overflow-hidden">
            <ToggleRow
              icon="percent"
              label="Earns interest"
              detail="Bank savings, slice, etc."
              value={earns}
              onChange={setEarns}
            />
          </Card>
          {earns && (
            <View className="gap-3">
              <Host matchContents={{ vertical: true }} style={{ width: '100%' }}>
                <TextInput
                  defaultValue={rateText}
                  onChangeText={(t) => {
                    setRateText(t);
                    setError(null);
                  }}
                  placeholder="Interest % per year, e.g. 3.5"
                  keyboardType="decimal-pad"
                  style={fieldStyle}
                  textStyle={{ fontSize: 18, color: colors.text }}
                  placeholderTextColor={colors.textMuted}
                />
              </Host>
              <Text className="text-sm font-semibold uppercase tracking-wide text-muted">Interest added</Text>
              <View className="flex-row flex-wrap gap-2">
                {COMPOUNDING_CHOICES.map((c) => (
                  <Chip key={c} label={COMPOUNDING_LABEL[c]} selected={compounding === c} onPress={() => setCompounding(c)} />
                ))}
              </View>
              <Text className="text-xs leading-5 text-muted">
                Vault estimates the interest. Whenever you check your bank, use “Correct balance” to match it exactly.
              </Text>
            </View>
          )}
        </View>

        {error && <Text className="text-sm text-expense">{error}</Text>}

        <AppButton label={pot ? 'Save' : 'Create account'} busy={busy} onPress={saveOnce} />
        {pot && <AppButton label="Close account" variant="text" color="#e11d48" onPress={confirmClose} />}
      </ScrollView>
    </>
  );
}
