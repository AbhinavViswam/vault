import { Host, Slider, Switch, TextInput } from '@expo/ui';
import { type Href, router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { listBillOccurrences } from '@/db/bills-repo';
import { listGoals, type GoalWithSaved } from '@/db/goals-repo';
import { reapplySetupBalance } from '@/db/net-worth-repo';
import {
  getLatestPlan,
  getPaydayDay,
  getPaySchedule,
  getPaySplit,
  getPlanForCycle,
  savePaydayPlan,
  setPayFrequency,
  setPaySplit,
  setPayWeekday,
} from '@/db/plan-repo';
import { createTransaction, listCategories } from '@/db/repo';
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
import {
  isEarned,
  PAY_FREQUENCIES,
  PAY_FREQUENCY_HINT,
  PAY_FREQUENCY_LABEL,
  WEEKDAYS,
  type PayFrequency,
  type PaySchedule,
} from '@/domain/pay';
import { useCurrency } from '@/hooks/use-currency';
import { toISODate } from '@/lib/dates';
import { formatMoney, minorToInput, parseMoney } from '@/lib/money';
import { BUCKET_COLOR, usePalette } from '@/lib/palette';
import { AppButton } from '@/components/button';
import { PotPicker } from '@/components/pot-picker';
import { useSaveGuard } from '@/hooks/use-save-guard';

const HOME = '/' as Href;

const PRESETS: { label: string; split: Split }[] = [
  { label: '50 / 30 / 20', split: DEFAULT_SPLIT },
  { label: '60 / 20 / 20', split: { needs: 60, wants: 20, savings: 20 } },
  { label: '50 / 20 / 30', split: { needs: 50, wants: 20, savings: 30 } },
  { label: '70 / 20 / 10', split: { needs: 70, wants: 20, savings: 10 } },
];

type Loaded = {
  paydayDay: number;
  schedule: PaySchedule;
  /** Needs/Wants/Savings % used for daily/weekly/irregular pay. */
  paySplit: Split;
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
    schedule: await getPaySchedule(db),
    paySplit: await getPaySplit(db),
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
  const params = useLocalSearchParams<{ cycleStart?: string; from?: string; amount?: string; fromTx?: string }>();
  const { data } = useQuery(`payday:${params.cycleStart ?? 'new'}`, (db) =>
    load(db, params.cycleStart)
  );
  return (
    <>
      <Stack.Screen options={{ title: 'My pay' }} />
      {data && (
        <PayScreen
          loaded={data}
          fromOnboarding={params.from === 'onboarding'}
          fixedCycle={!!params.cycleStart}
          prefill={params.amount && params.fromTx ? { amount: params.amount, txId: Number(params.fromTx) } : null}
        />
      )}
    </>
  );
}

/** "How do you get paid?" on top, then the matching form. */
/** Income just logged with + that the user said is their salary: the plan replaces that entry. */
type Prefill = { amount: string; txId: number } | null;

function PayScreen({
  loaded,
  fromOnboarding,
  fixedCycle,
  prefill,
}: {
  loaded: Loaded;
  fromOnboarding: boolean;
  fixedCycle: boolean;
  prefill: Prefill;
}) {
  // Only switches the form below — the pay type is saved with Save / Apply plan (back = no change).
  const [frequency, setFrequency] = useState<PayFrequency>(loaded.schedule.frequency);

  return (
    <ScrollView
      className="flex-1 bg-canvas dark:bg-neutral-950"
      contentContainerClassName="gap-6 p-5 pb-16"
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets>
      {/* Editing a past salary plan from the Plan tab: the pay type isn't the question. */}
      {!fixedCycle && (
        <Section label="How do you get paid?">
          <View className="flex-row flex-wrap gap-2">
            {PAY_FREQUENCIES.map((f) => (
              <Chip key={f} label={PAY_FREQUENCY_LABEL[f]} selected={f === frequency} onPress={() => setFrequency(f)} />
            ))}
          </View>
          <Text className="text-sm text-muted">{PAY_FREQUENCY_HINT[frequency]}</Text>
        </Section>
      )}
      {isEarned(frequency) && !fixedCycle ? (
        <EarnedPayForm key={frequency} loaded={loaded} frequency={frequency} fromOnboarding={fromOnboarding} />
      ) : (
        <PaydayForm loaded={loaded} fromOnboarding={fromOnboarding} prefill={prefill} saveMonthly={!fixedCycle} />
      )}
    </ScrollView>
  );
}

function done(fromOnboarding: boolean) {
  if (fromOnboarding || !router.canGoBack()) router.replace(HOME);
  else router.back();
}

const EARNED_COPY: Record<Exclude<PayFrequency, 'monthly'>, { title: string; subtitle: string; amount: string }> = {
  daily: {
    title: 'Got paid today?',
    subtitle: 'Log what you earned. Vault budgets only money you actually have — never tomorrow’s wages.',
    amount: 'Earned today',
  },
  weekly: {
    title: 'This week’s pay',
    subtitle: 'Log your pay when it comes. Savings go aside first, the rest is spread over the week.',
    amount: 'Pay received',
  },
  irregular: {
    title: 'Money came in?',
    subtitle: 'Log each payment as it arrives. Vault spreads what you’ve earned over the rest of the month.',
    amount: 'Amount received',
  },
};

/** Daily / weekly / irregular: set the split, and log a pay (savings go aside first). */
function EarnedPayForm({
  loaded,
  frequency,
  fromOnboarding,
}: {
  loaded: Loaded;
  frequency: Exclude<PayFrequency, 'monthly'>;
  fromOnboarding: boolean;
}) {
  const db = useSQLiteContext();
  const currency = useCurrency();
  const colors = usePalette();
  const copy = EARNED_COPY[frequency];

  const [weekday, setWeekday] = useState(loaded.schedule.weekday);
  const [amountText, setAmountText] = useState('');
  const [split, setSplit] = useState<Split>(loaded.paySplit);
  const [moveAside, setMoveAside] = useState(true);
  const [potId, setPotId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { busy: saving, guard } = useSaveGuard();

  const incomeCats = loaded.categories.filter((c) => c.type === 'income');
  const savingCats = loaded.categories.filter((c) => c.type === 'saving');
  const [incomeCatId, setIncomeCatId] = useState((incomeCats.find((c) => c.name === 'Salary') ?? incomeCats[0])?.id);
  const savingsCat = savingCats[0];

  const income = parseMoney(amountText) ?? 0;
  const amounts = splitAmounts(income, split);
  const saveNow = moveAside && amounts.savings > 0 && savingsCat != null;

  // Saved with Save, like the pay type.
  const pickWeekday = (d: number) => setWeekday(d);

  const saveOnce = guard(save);

  async function save() {
    if (amountText.trim() && !income) return setError('Enter the amount you received, or leave it empty.');
    if (income && incomeCatId == null) return setError('No income category found.');
    try {
      await setPayFrequency(db, frequency);
      if (frequency === 'weekly') await setPayWeekday(db, weekday);
      await setPaySplit(db, split);
      if (income && incomeCatId != null) {
        const date = toISODate(new Date());
        await createTransaction(db, { type: 'income', category_id: incomeCatId, amount: income, note: 'Pay', date });
        if (saveNow) {
          await createTransaction(db, {
            type: 'saving',
            category_id: savingsCat.id,
            amount: amounts.savings,
            note: 'From my pay',
            date,
            pot_id: potId,
          });
        }
      }
      notifyDataChanged();
      done(fromOnboarding);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <>
      <View className="gap-1">
        <Text className="text-2xl font-bold text-ink dark:text-neutral-50">{copy.title}</Text>
        <Text className="text-base text-muted">{copy.subtitle}</Text>
      </View>

      {frequency === 'weekly' && (
        <Section label="Payday">
          <View className="flex-row flex-wrap gap-2">
            {WEEKDAYS.map((name, d) => (
              <Chip key={name} label={name.slice(0, 3)} selected={d === weekday} onPress={() => pickWeekday(d)} />
            ))}
          </View>
        </Section>
      )}

      <Section label={copy.amount}>
        <Host matchContents={{ vertical: true }} style={{ width: '100%' }}>
          <TextInput
            defaultValue={amountText}
            onChangeText={(t) => {
              setAmountText(t);
              setError(null);
            }}
            placeholder={frequency === 'daily' ? '600' : frequency === 'weekly' ? '4000' : '15000'}
            keyboardType="decimal-pad"
            style={{ backgroundColor: colors.field, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, width: '100%' }}
            textStyle={{ fontSize: 30, fontWeight: '700', color: colors.text }}
            placeholderTextColor={colors.textMuted}
          />
        </Host>
        {incomeCats.length > 1 && (
          <View className="flex-row flex-wrap gap-2">
            {incomeCats.map((c) => (
              <Chip key={c.id} label={c.name} selected={c.id === incomeCatId} onPress={() => setIncomeCatId(c.id)} />
            ))}
          </View>
        )}
        {fromOnboarding && (
          <Text className="text-sm text-muted">
            Leave it empty if this money is already in the balance you entered — just set your split below.
          </Text>
        )}
      </Section>

      <Section label="Split every pay">
        <SplitEditor split={split} setSplit={setSplit} amounts={amounts} currency={currency} />
      </Section>

      {income > 0 && amounts.savings > 0 && (
        <Section label="Savings">
          <View className="gap-3 rounded-2xl bg-white card-shadow p-4 dark:bg-neutral-900">
            <Host matchContents={{ vertical: true }} style={{ width: '100%' }} seedColor={colors.brand}>
              <Switch
                label={`Move ${formatMoney(amounts.savings, currency)} aside now`}
                value={moveAside}
                onValueChange={setMoveAside}
              />
            </Host>
            {moveAside && <PotPicker value={potId} onChange={setPotId} />}
          </View>
        </Section>
      )}

      <View className="rounded-2xl bg-brand p-4">
        <Text className="text-sm text-white/80">From now on</Text>
        <Text className="text-base font-semibold text-white">
          Each time you log pay (+ → Income), Vault offers to put {split.savings}% aside, and your daily budget grows
          with what you earn.
        </Text>
      </View>

      {error && <Text className="text-sm text-expense">{error}</Text>}

      <AppButton label={income ? 'Save pay' : 'Save'} busy={saving} onPress={saveOnce} />
      {fromOnboarding && (
        <Pressable onPress={() => done(true)} className="items-center py-2">
          <Text className="text-base text-muted">Skip for now</Text>
        </Pressable>
      )}
    </>
  );
}

/** Needs / Wants / Savings bar, presets and sliders. */
function SplitEditor({
  split,
  setSplit,
  amounts,
  currency,
}: {
  split: Split;
  setSplit: (fn: (s: Split) => Split) => void;
  amounts: Split;
  currency: string;
}) {
  return (
    <>
      <View className="h-4 flex-row overflow-hidden rounded-full">
        {BUCKETS.map((b) =>
          split[b] > 0 ? <View key={b} style={{ flex: split[b], backgroundColor: BUCKET_COLOR[b] }} /> : null
        )}
      </View>

      <View className="flex-row flex-wrap gap-2">
        {PRESETS.map((p) => (
          <Chip
            key={p.label}
            label={p.label}
            selected={p.split.needs === split.needs && p.split.wants === split.wants && p.split.savings === split.savings}
            onPress={() => setSplit(() => p.split)}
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
            <Slider value={split[b]} min={0} max={100} step={5} onValueChange={(v) => setSplit((s) => rebalanceSplit(s, b, v))} />
          </Host>
        </View>
      ))}
    </>
  );
}

function PaydayForm({
  loaded,
  fromOnboarding,
  prefill = null,
  saveMonthly = false,
}: {
  loaded: Loaded;
  fromOnboarding: boolean;
  prefill?: Prefill;
  /** Chosen "Monthly" on this screen: save that pay type with the plan. */
  saveMonthly?: boolean;
}) {
  const db = useSQLiteContext();
  const currency = useCurrency();
  const colors = usePalette();

  const [cycle, setCycle] = useState<Cycle>(loaded.suggested);
  const existing = loaded.existing[cycle.start] ?? null;
  const base = existing ?? loaded.latest;

  const [amountText, setAmountText] = useState(prefill ? prefill.amount : base ? minorToInput(base.income) : '');
  const [split, setSplit] = useState<Split>(
    base ? { needs: base.needs_pct, wants: base.wants_pct, savings: base.savings_pct } : DEFAULT_SPLIT
  );
  const [moveAside, setMoveAside] = useState(existing ? existing.savings_tx_id != null : true);
  // Switching "This salary is for": show THAT period's plan (or the latest as a starting point).
  const [amountKey, setAmountKey] = useState(0); // the native input only reads its starting text
  function pickCycle(c: Cycle) {
    setCycle(c);
    const ex = loaded.existing[c.start] ?? null;
    const b = ex ?? loaded.latest;
    if (!prefill) {
      setAmountText(b ? minorToInput(b.income) : '');
      setAmountKey((k) => k + 1);
    }
    setSplit(b ? { needs: b.needs_pct, wants: b.wants_pct, savings: b.savings_pct } : DEFAULT_SPLIT);
    setMoveAside(ex ? ex.savings_tx_id != null : true);
  }

  const incomeCats = loaded.categories.filter((c) => c.type === 'income');
  const savingCats = loaded.categories.filter((c) => c.type === 'saving');
  const salaryCat = incomeCats.find((c) => c.name === 'Salary') ?? incomeCats[0];
  const [savingsCatId, setSavingsCatId] = useState(savingCats[0]?.id);
  const [goalId, setGoalId] = useState<number | null>(null);

  const [error, setError] = useState<string | null>(null);
  const { busy: saving, guard } = useSaveGuard();

  const income = parseMoney(amountText) ?? 0;
  const amounts = splitAmounts(income, split);
  const bills = loaded.billsByCycle[cycle.start] ?? 0;
  const perDay = Math.max(
    0,
    Math.floor((amounts.needs + amounts.wants - bills) / daysBetween(cycle.start, cycle.end) / 100) * 100
  );

  const applyOnce = guard(apply);

  async function apply() {
    if (!income) return setError('Enter the salary you received.');
    if (!salaryCat) return setError('No income category found.');
    try {
      if (saveMonthly) await setPayFrequency(db, 'monthly');
      const now = new Date();
      // The salary was already logged with + — the plan records it, so drop that entry (no double count).
      if (prefill) await db.runAsync("DELETE FROM transactions WHERE id = ? AND type = 'income'", prefill.txId);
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
      done(fromOnboarding);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <>
      <View className="gap-1">
        <Text className="text-2xl font-bold text-ink dark:text-neutral-50">
          {existing ? 'Update your plan' : 'Salary arrived?'}
        </Text>
        <Text className="text-base text-muted">
          Split it before you spend any of it. Savings go aside first.
        </Text>
      </View>

      <Section label="Salary received">
        <Host matchContents={{ vertical: true }} style={{ width: '100%' }}>
          <TextInput
            key={amountKey}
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
                onPress={() => pickCycle(c)}
              />
            ))}
          </View>
        </Section>
      )}

      <Section label="Split">
        <SplitEditor split={split} setSplit={setSplit} amounts={amounts} currency={currency} />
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

      <AppButton label={existing ? 'Update plan' : 'Apply plan'} busy={saving} onPress={applyOnce} />
      {fromOnboarding && (
        <Pressable onPress={() => done(true)} className="items-center py-2">
          <Text className="text-base text-muted">I’ll do this on payday</Text>
        </Pressable>
      )}
    </>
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
      accessibilityRole="button"
      accessibilityState={{ selected }}
      className={`rounded-full px-4 py-2 ${selected ? 'bg-brand' : 'bg-white dark:bg-neutral-800'}`}>
      <Text
        className={`text-sm font-medium ${selected ? 'text-white' : 'text-neutral-800 dark:text-neutral-200'}`}>
        {label}
      </Text>
    </Pressable>
  );
}
