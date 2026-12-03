import { Host, TextInput } from '@expo/ui';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { showAlert } from '@/components/alert';
import { AppButton } from '@/components/button';
import { Card } from '@/components/card';
import { Chip } from '@/components/chip';
import { ToggleRow } from '@/components/list';
import { getPot, removePot, savePot, type PotView } from '@/db/pots-repo';
import { notifyDataChanged, useQuery } from '@/db/store';
import { COMPOUNDING_LABEL, formatRate, parseRate, type Compounding } from '@/domain/investments';
import { usePalette } from '@/lib/palette';

const EMOJIS = ['🏦', '💵', '👛', '🐷', '📱', '🏠', '💳', '🪙', '🔒', '🎯'];
const COMPOUNDING_CHOICES: Compounding[] = ['daily', 'monthly', 'quarterly'];
const SUGGESTIONS = ['SBI savings', 'Cash at home', 'Slice', 'Emergency fund', 'Piggy bank'];

/** Create or edit a savings pot. */
export default function PotEditScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data: pot } = useQuery(`pot:${id ?? 'new'}`, (db) => (id ? getPot(db, Number(id)) : Promise.resolve(null)));
  // Editing: wait for the pot, and render nothing once it's deleted (the screen is closing).
  if (id && !pot) return null;
  return <PotForm pot={pot ?? null} />;
}

function PotForm({ pot }: { pot: PotView | null }) {
  const db = useSQLiteContext();
  const colors = usePalette();
  const [name, setName] = useState(pot?.name ?? '');
  const [emoji, setEmoji] = useState(pot?.emoji ?? '🏦');
  const [earns, setEarns] = useState((pot?.rate_bp ?? 0) > 0);
  const [rateText, setRateText] = useState(pot && pot.rate_bp > 0 ? formatRate(pot.rate_bp).replace('%', '') : '');
  const [compounding, setCompounding] = useState<Compounding>(pot?.compounding ?? 'quarterly');
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const trimmed = name.trim();
    if (!trimmed) return setError('Give it a name, like “SBI savings” or “Cash at home”.');
    const rate = earns ? parseRate(rateText) : 0;
    if (earns && (rate === null || rate <= 0)) return setError('Enter the interest rate, like 3.5.');
    const newId = await savePot(db, { name: trimmed, emoji, rate_bp: rate ?? 0, compounding }, pot?.id);
    notifyDataChanged();
    if (pot) router.back();
    else router.replace({ pathname: '/pot', params: { id: String(newId) } });
  }

  function confirmDelete() {
    if (!pot) return;
    const potId = pot.id;
    showAlert(
      `Delete ${pot.name}?`,
      'Savings you put in it stay in your history (just not in a pot). Withdrawals, transfers and corrections for this pot are removed.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await removePot(db, potId);
            notifyDataChanged();
            router.dismissTo('/goals');
          },
        },
      ]
    );
  }

  const fieldStyle = { backgroundColor: colors.field, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, width: '100%' as const };

  return (
    <>
      <Stack.Screen options={{ title: pot ? 'Edit pot' : 'New savings pot' }} />
      <ScrollView className="flex-1 bg-canvas" contentContainerClassName="gap-5 p-5 pb-16" keyboardShouldPersistTaps="handled">
        {!pot && (
          <Text className="text-base leading-6 text-muted">
            A pot is a place where your saved money sits — a bank savings account, cash at home, a wallet app.
          </Text>
        )}

        <View className="gap-2">
          <Text className="text-sm font-semibold uppercase tracking-wide text-muted">Name</Text>
          <Host matchContents={{ vertical: true }} style={{ width: '100%' }}>
            <TextInput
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
                <Chip key={s} label={s} selected={false} onPress={() => setName(s)} />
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
                accessibilityLabel={`Icon ${e}`}
                className={`h-12 w-12 items-center justify-center rounded-2xl ${emoji === e ? 'border-2 border-brand bg-brand-soft' : 'bg-white dark:bg-neutral-800'}`}>
                <Text className="text-2xl">{e}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View className="gap-2">
          <Card className="overflow-hidden">
            <ToggleRow icon="percent" label="Earns interest" detail="Bank savings, slice, etc." value={earns} onChange={setEarns} />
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

        <AppButton label={pot ? 'Save' : 'Create pot'} onPress={save} />
        {pot && <AppButton label="Delete pot" variant="text" color="#e11d48" onPress={confirmDelete} />}
      </ScrollView>
    </>
  );
}
