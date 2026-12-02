import { Host, Slider, Switch, TextInput } from '@expo/ui';
import { type Href, router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { listBillOccurrences } from '@/db/bills-repo';
import { listGoals, type GoalWithSaved } from '@/db/goals-repo';
import { reapplySetupBalance } from '@/db/net-worth-repo';
import { getLatestPlan, getPaydayDay, getPlanForCycle, savePaydayPlan } from '@/db/plan-repo';
import { listCategories } from '@/db/repo';
import { notifyDataChanged, useQuery } from '@/db/store';
import { BUCKETS, BUCKET_LABEL, type BudgetPlan, type Category } from '@/db/types';
import {
  cycleFor,
  daysBetween,
  DEFAULT_SPLIT,
  formatCycle,
  rebalanceSplit,
  shiftCycle,
  splitAmounts,
  suggestedPlanCycle,
  type Cycle,
  type Split,
} from '@/domain/budget';
import { useCurrency } from '@/hooks/use-currency';
import { toISODate } from '@/lib/dates';
import { formatMoney, minorToInput, parseMoney } from '@/lib/money';
import { BUCKET_COLOR, usePalette } from '@/lib/palette';
import { AppButton } from '@/components/button';

const HOME = '/' as Href;

const PRESETS: { label: string; split: Split }[] = [
  { label: '50 / 30 / 20', split: DEFAULT_SPLIT },
  { label: '60 / 20 / 20', split: { needs: 60, wants: 20, savings: 20 } },
  { label: '50 / 20 / 30', split: { needs: 50, wants: 20, savings: 30 } },
  { label: '70 / 20 / 10', split: { needs: 70, wants: 20, savings: 10 } },
];

type Loaded = {
  paydayDay: number;
  categories: Category[];
  latest: BudgetPlan | null;
  goals: GoalWithSaved[];
  /** Total bills due in each candidate cycle, by cycle start. */
  billsByCycle: Record<string, number>;
  /** Plans already saved for the two candidate cycles. */
  existing: Record<string, BudgetPlan | null>;
  candidates: Cycle[];
  suggested: Cycle;
};

async function load(db: Parameters<typeof getPaydayDay>[0], cycleStart?: string): Promise<Loaded> {
  const paydayDay = await getPaydayDay(db);
  const today = new Date();
  const current = cycleFor(today, paydayDay);
  const candidates = cycleStart
    ? [cycleFor(new Date(`${cycleStart}T00:00:00`), paydayDay)]
    : [current, shiftCycle(current, 1, paydayDay)];
  const suggested = cycleStart ? candidates[0] : suggestedPlanCycle(today, paydayDay);
  const existing: Record<string, BudgetPlan | null> = {};
  const billsByCycle: Record<string, number> = {};
  for (const c of candidates) {
    existing[c.start] = await getPlanForCycle(db, c.start);
    const occ = await listBillOccurrences(db, c.start, c.end);
    billsByCycle[c.start] = occ.reduce((s, o) => s + o.bill.amount, 0);
  }
  return {
    paydayDay,
    categories: await listCategories(db),
    latest: await getLatestPlan(db),
    goals: await listGoals(db),
    billsByCycle,
    existing,
    candidates,
    suggested,
  };
}

export default function PaydayScreen() {
  const params = useLocalSearchParams<{ cycleStart?: string; from?: string }>();
  const { data } = useQuery(`payday:${params.cycleStart ?? 'new'}`, (db) =>
    load(db, params.cycleStart)
  );
  return (
    <>
      <Stack.Screen options={{ title: 'Payday' }} />
      {data && <PaydayForm loaded={data} fromOnboarding={params.from === 'onboarding'} />}
    </>
  );
}

function PaydayForm({ loaded, fromOnboarding }: { loaded: Loaded; fromOnboarding: boolean }) {
  const db = useSQLiteContext();
  const currency = useCurrency();
  const colors = usePalette();

  const [cycle, setCycle] = useState<Cycle>(loaded.suggested);
  const existing = loaded.existing[cycle.start] ?? null;
  const base = existing ?? loaded.latest;

  const [amountText, setAmountText] = useState(base ? minorToInput(base.income) : '');
  const [split, setSplit] = useState<Split>(
    base ? { needs: base.needs_pct, wants: base.wants_pct, savings: base.savings_pct } : DEFAULT_SPLIT
  );
  const [moveAside, setMoveAside] = useState(existing ? existing.savings_tx_id != null : true);

  const incomeCats = loaded.categories.filter((c) => c.type === 'income');
  const savingCats = loaded.categories.filter((c) => c.type === 'saving');
  const salaryCat = incomeCats.find((c) => c.name === 'Salary') ?? incomeCats[0];
  const [savingsCatId, setSavingsCatId] = useState(savingCats[0]?.id);
  const [goalId, setGoalId] = useState<number | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const income = parseMoney(amountText) ?? 0;
  const amounts = splitAmounts(income, split);
  const bills = loaded.billsByCycle[cycle.start] ?? 0;
  const perDay = Math.max(
    0,
    Math.floor((amounts.needs + amounts.wants - bills) / daysBetween(cycle.start, cycle.end) / 100) * 100
  );

  function done() {
    if (fromOnboarding || !router.canGoBack()) router.replace(HOME);
    else router.back();
  }

  async function apply() {
    if (!income) return setError('Enter the salary you received.');
    if (!salaryCat) return setError('No income category found.');
    setSaving(true);
    try {
      const now = new Date();
      await savePaydayPlan(db, {
        cycle,
        income,
        split,
        salaryCategoryId: salaryCat.id,
        savingsCategoryId: moveAside ? (savingsCatId ?? null) : null,
        goalId: moveAside ? goalId : null,
        receivedOn: toISODate(now),
      });
      // If this is the salary that was already in the bank balance typed during setup, don't count it twice.
      await reapplySetupBalance(db, income, cycle, cycleFor(now, loaded.paydayDay).start);
      notifyDataChanged();
      done();
    } catch (e) {
      setSaving(false);
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <ScrollView
      className="flex-1 bg-canvas dark:bg-neutral-950"
      contentContainerClassName="gap-6 p-5 pb-16"
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets>
      <View className="gap-1">
        <Text className="text-2xl font-bold text-ink dark:text-neutral-50">
          {existing ? 'Update your plan' : 'Salary arrived?'}
        </Text>
        <Text className="text-base text-muted">
          Split it before you spend a single rupee. Savings go aside first.
        </Text>
      </View>

      <Section label="Salary received">
        <Host matchContents={{ vertical: true }} style={{ width: '100%' }}>
          <TextInput
            defaultValue={amountText}
            onChangeText={(t) => {
              setAmountText(t);
              setError(null);
            }}
            placeholder="30000"
            keyboardType="decimal-pad"
            autoFocus={!base}
            style={{
              backgroundColor: colors.field,
              borderRadius: 14,
              paddingHorizontal: 14,
              paddingVertical: 12,
              width: '100%',
            }}
            textStyle={{ fontSize: 30, fontWeight: '700', color: colors.text }}
            placeholderTextColor={colors.textMuted}
          />
        </Host>
      </Section>

      {loaded.candidates.length > 1 && (
        <Section label="This salary is for">
          <View className="flex-row gap-2">
            {loaded.candidates.map((c) => (
              <Chip
                key={c.start}
                label={formatCycle(c)}
                selected={c.start === cycle.start}
                onPress={() => setCycle(c)}
              />
            ))}
          </View>
        </Section>
      )}

      <Section label="Split">
        {/* Stacked bar */}
        <View className="h-4 flex-row overflow-hidden rounded-full">
          {BUCKETS.map((b) =>
            split[b] > 0 ? (
              <View key={b} style={{ flex: split[b], backgroundColor: BUCKET_COLOR[b] }} />
            ) : null
          )}
        </View>

        <View className="flex-row flex-wrap gap-2">
          {PRESETS.map((p) => (
            <Chip
              key={p.label}
              label={p.label}
              selected={
                p.split.needs === split.needs &&
                p.split.wants === split.wants &&
                p.split.savings === split.savings
              }
              onPress={() => setSplit(p.split)}
            />
          ))}
        </View>

        {BUCKETS.map((b) => (
          <View key={b} className="gap-1 rounded-2xl bg-white card-shadow p-4 dark:bg-neutral-900">
            <View className="flex-row items-baseline justify-between">
              <View className="flex-row items-center gap-2">
                <View className="h-3 w-3 rounded-full" style={{ backgroundColor: BUCKET_COLOR[b] }} />
                <Text className="text-base font-semibold text-ink dark:text-neutral-50">
                  {BUCKET_LABEL[b]} · {split[b]}%
                </Text>
              </View>
              <Text className="text-lg font-bold tabular-nums" style={{ color: BUCKET_COLOR[b] }}>
                {formatMoney(amounts[b], currency)}
              </Text>
            </View>
            <Host matchContents={{ vertical: true }} style={{ width: '100%' }} seedColor={BUCKET_COLOR[b]}>
              <Slider
                value={split[b]}
                min={0}
                max={100}
                step={5}
                onValueChange={(v) => setSplit((s) => rebalanceSplit(s, b, v))}
              />
            </Host>
          </View>
        ))}
      </Section>

      <Section label="Savings">
        <View className="rounded-2xl bg-white card-shadow p-4 dark:bg-neutral-900">
          <Host matchContents={{ vertical: true }} style={{ width: '100%' }} seedColor={colors.brand}>
            <Switch
              label={`Move ${formatMoney(amounts.savings, currency)} aside now`}
              value={moveAside}
              onValueChange={setMoveAside}
            />
          </Host>
          {moveAside && (
            <View className="mt-3 flex-row flex-wrap gap-2">
              {savingCats.map((c) => (
                <Chip
                  key={c.id}
                  label={c.name}
                  selected={c.id === savingsCatId}
                  onPress={() => setSavingsCatId(c.id)}
                />
              ))}
            </View>
          )}
          {moveAside && loaded.goals.length > 0 && (
            <>
              <Text className="mt-4 text-sm text-muted">Towards a goal</Text>
              <View className="mt-2 flex-row flex-wrap gap-2">
                <Chip label="No goal" selected={goalId === null} onPress={() => setGoalId(null)} />
                {loaded.goals.map((g) => (
                  <Chip
                    key={g.id}
                    label={`${g.emoji} ${g.name}`}
                    selected={g.id === goalId}
                    onPress={() => setGoalId(g.id)}
                  />
                ))}
              </View>
            </>
          )}
        </View>
      </Section>

      {income > 0 && (
        <View className="rounded-2xl bg-brand p-4">
          <Text className="text-sm text-white/80">That leaves you about</Text>
          <Text className="text-2xl font-bold text-white">
            {formatMoney(perDay, currency)} / day
          </Text>
          <Text className="text-sm text-white/80">
            for day-to-day spending, {formatCycle(cycle)}
            {bills > 0 ? ` (after ${formatMoney(bills, currency)} of bills)` : ''}
          </Text>
        </View>
      )}

      {error && <Text className="text-sm text-expense">{error}</Text>}

      <AppButton label={existing ? 'Update plan' : 'Apply plan'} disabled={saving} onPress={apply} />
      {fromOnboarding && (
        <Pressable onPress={done} className="items-center py-2">
          <Text className="text-base text-muted">I’ll do this on payday</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View className="gap-3">
      <Text className="text-sm font-semibold uppercase tracking-wide text-muted">{label}</Text>
      {children}
    </View>
  );
}

function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      className={`rounded-full px-4 py-2 ${selected ? 'bg-brand' : 'bg-white dark:bg-neutral-800'}`}>
      <Text
        className={`text-sm font-medium ${selected ? 'text-white' : 'text-neutral-800 dark:text-neutral-200'}`}>
        {label}
      </Text>
    </Pressable>
  );
}
