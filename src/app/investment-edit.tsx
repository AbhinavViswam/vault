import { Host, TextInput } from '@expo/ui';
import { DateTimePicker } from '@expo/ui/community/datetime-picker';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { getInvestment, saveInvestment, type Funding, type InvestmentView } from '@/db/investments-repo';
import { accountTooLow } from '@/db/pots-repo';
import { notifyDataChanged, useQuery } from '@/db/store';
import {
  addMonthsISO,
  COMPOUNDING_LABEL,
  COMPOUNDINGS,
  formatTerm,
  INVESTMENT_KINDS,
  KIND_INFO,
  monthsBetween,
  parseRate,
  summarize,
  valueAt,
  type Compounding,
  type InvestmentKind,
} from '@/domain/investments';
import { useCurrency } from '@/hooks/use-currency';
import { fromISODate, toISODate } from '@/lib/dates';
import { formatMoney, minorToInput, parseMoney } from '@/lib/money';
import { usePalette } from '@/lib/palette';
import { AppButton } from '@/components/button';
import { FundingPicker } from '@/components/funding-picker';
import { useSaveGuard } from '@/hooks/use-save-guard';
import { RemovedNotice } from '@/components/removed-notice';

const TERMS = [6, 12, 24, 36, 60];
type Term = number | 'custom' | 'none';

export default function InvestmentEditScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const invId = id ? Number(id) : undefined;
  const { data: inv } = useQuery(`investment:${invId ?? 'new'}`, (db) =>
    invId ? getInvestment(db, invId) : Promise.resolve(null)
  );
  return (
    <>
      <Stack.Screen options={{ title: invId ? 'Edit investment' : 'New investment' }} />
      {invId && inv === null && <RemovedNotice what="This investment" />}
      {inv !== undefined && !(invId && inv === null) && <InvestmentForm inv={inv} />}
    </>
  );
}

function initialTerm(inv: InvestmentView | null, kind: InvestmentKind): { term: Term; custom: string | null } {
  if (!inv) {
    const months = KIND_INFO[kind].defaultMonths;
    return { term: months ?? 'none', custom: null };
  }
  if (!inv.maturity_date) return { term: 'none', custom: null };
  const months = monthsBetween(inv.start_date, inv.maturity_date);
  return addMonthsISO(inv.start_date, months) === inv.maturity_date
    ? { term: months, custom: null }
    : { term: 'custom', custom: inv.maturity_date };
}

function InvestmentForm({ inv }: { inv: InvestmentView | null }) {
  const { busy, guard } = useSaveGuard();
  const db = useSQLiteContext();
  const colors = usePalette();
  const currency = useCurrency();
  const today = toISODate(new Date());

  const [kind, setKind] = useState<InvestmentKind>(inv?.kind ?? 'fd');
  const info = KIND_INFO[kind];
  const [name, setName] = useState(inv?.name ?? '');
  const [amountText, setAmountText] = useState(inv ? minorToInput(inv.amount) : '');
  const [rateText, setRateText] = useState(inv ? String(inv.rate_bp / 100) : String(info.defaultRate));
  const [compounding, setCompounding] = useState<Compounding>(inv?.compounding ?? info.compounding);
  const [start, setStart] = useState(inv?.start_date ?? today);
  const init = initialTerm(inv, kind);
  const [term, setTerm] = useState<Term>(init.term);
  const [customDate, setCustomDate] = useState<string | null>(init.custom);
  const [picking, setPicking] = useState<'start' | 'maturity' | null>(null);
  const [funding, setFunding] = useState<Funding>(null);
  const [error, setError] = useState<string | null>(null);

  const amount = parseMoney(amountText);
  const rate = parseRate(rateText);
  const maturity = term === 'none' ? null : term === 'custom' ? customDate : addMonthsISO(start, term);

  const field = { backgroundColor: colors.field, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, width: '100%' as const };

  function pickKind(k: InvestmentKind) {
    if (k === kind) return;
    const next = KIND_INFO[k];
    setKind(k);
    setRateText(String(next.defaultRate));
    setCompounding(next.compounding);
    setTerm(next.defaultMonths ?? (next.maturity === 'required' ? 12 : 'none'));
    setCustomDate(null);
  }

  const terms = [...TERMS];
  if (typeof term === 'number' && !terms.includes(term)) terms.push(term);
  terms.sort((a, b) => a - b);

  // Live preview of the growth.
  let preview: { title: string; value: number; paid: number } | null = null;
  if (amount && rate !== null) {
    const draft = {
      kind,
      amount,
      rate_bp: rate,
      compounding,
      start_date: start,
      maturity_date: maturity,
      current_value: null,
      value_date: null,
    };
    if (maturity && maturity > start) {
      const s = summarize(draft, [], start);
      preview = {
        title: `At maturity · ${fromISODate(maturity).toLocaleDateString(undefined, { dateStyle: 'medium' })}`,
        value: s.maturityValue!,
        paid: s.investedAtMaturity!,
      };
    } else {
      const inAYear = addMonthsISO(start, 12);
      const v = valueAt(draft, [], inAYear);
      preview = { title: 'After 1 year', value: v.value, paid: v.invested };
    }
  }

  const saveOnce = guard(save);

  async function save() {
    if (!name.trim()) return setError(`Give it a name, like “${info.recurring ? 'Post office RD' : 'SBI FD'}”.`);
    if (!amount) return setError(info.recurring ? 'Enter the monthly instalment.' : 'Enter the amount invested.');
    if (rate === null) return setError('Enter the interest rate, like 7 or 7.25.');
    if (info.maturity === 'required' && !maturity) return setError('Pick when it matures.');
    if (maturity && maturity <= start) return setError('Maturity has to be after the start date.');
    if (start > toISODate(new Date())) return setError('The start date can’t be in the future.');
    const low = !inv && !info.recurring ? await accountTooLow(db, funding, amount) : null;
    if (low) return setError(`There’s only ${formatMoney(Math.max(0, low.balance), currency)} in ${low.name}.`);
    const id = await saveInvestment(
      db,
      { name: name.trim(), kind, amount, rate_bp: rate, compounding, start_date: start, maturity_date: maturity },
      { id: inv?.id, funding: !inv && !info.recurring ? funding : null }
    );
    notifyDataChanged();
    if (inv) router.back();
    else router.replace({ pathname: '/investment', params: { id: String(id) } });
  }

  return (
    <ScrollView
      className="flex-1 bg-canvas dark:bg-neutral-950"
      contentContainerClassName="gap-5 p-5 pb-16"
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets>
      <Field label="Type">
        <View className="flex-row flex-wrap gap-2">
          {INVESTMENT_KINDS.map((k) => (
            <Chip key={k} selected={k === kind} onPress={() => pickKind(k)} label={`${KIND_INFO[k].emoji} ${KIND_INFO[k].label}`} />
          ))}
        </View>
      </Field>

      <Field label="Name">
        <Host matchContents={{ vertical: true }} style={{ width: '100%' }}>
          <TextInput
            defaultValue={name}
            onChangeText={setName}
            placeholder={info.recurring ? 'Post office RD' : kind === 'fd' ? 'SBI FD' : info.label}
            autoFocus={!inv}
            autoCapitalize="sentences"
            style={field}
            textStyle={{ fontSize: 18, color: colors.text }}
            placeholderTextColor={colors.textMuted}
          />
        </Host>
      </Field>

      <Field label={info.recurring ? 'Monthly instalment' : 'Amount invested'}>
        <Host matchContents={{ vertical: true }} style={{ width: '100%' }}>
          <TextInput
            defaultValue={amountText}
            onChangeText={setAmountText}
            placeholder={info.recurring ? '5000' : '100000'}
            keyboardType="decimal-pad"
            style={field}
            textStyle={{ fontSize: 24, fontWeight: '700', color: colors.text }}
            placeholderTextColor={colors.textMuted}
          />
        </Host>
      </Field>

      <Field label={info.estimate ? 'Expected return (% per year)' : 'Interest rate (% per year)'}>
        <Host matchContents={{ vertical: true }} style={{ width: '100%' }}>
          <TextInput
            key={kind}
            defaultValue={rateText}
            onChangeText={setRateText}
            placeholder="7.0"
            keyboardType="decimal-pad"
            style={field}
            textStyle={{ fontSize: 20, fontWeight: '600', color: colors.text }}
            placeholderTextColor={colors.textMuted}
          />
        </Host>
      </Field>

      <Field label="Interest added">
        <View className="flex-row flex-wrap gap-2">
          {COMPOUNDINGS.map((c) => (
            <Chip key={c} selected={c === compounding} onPress={() => setCompounding(c)} label={COMPOUNDING_LABEL[c]} />
          ))}
        </View>
        {kind === 'fd' && compounding !== 'quarterly' && (
          <Text className="text-xs text-muted">Most Indian bank FDs add interest every 3 months.</Text>
        )}
      </Field>

      <Field label="Started on">
        <DateButton iso={start} onPress={() => setPicking('start')} />
      </Field>

      {info.maturity !== 'none' && (
        <Field label={info.recurring ? 'Runs for' : 'Matures after'}>
          <View className="flex-row flex-wrap gap-2">
            {terms.map((m) => (
              <Chip key={m} selected={term === m} onPress={() => setTerm(m)} label={formatTerm(m)} />
            ))}
            <Chip
              selected={term === 'custom'}
              onPress={() => {
                setTerm('custom');
                setPicking('maturity');
              }}
              label={term === 'custom' && customDate ? fromISODate(customDate).toLocaleDateString(undefined, { dateStyle: 'medium' }) : 'Pick date'}
            />
            {info.maturity === 'optional' && (
              <Chip selected={term === 'none'} onPress={() => setTerm('none')} label="No end date" />
            )}
          </View>
        </Field>
      )}

      {picking && (
        <DateTimePicker
          value={fromISODate(picking === 'start' ? start : (customDate ?? addMonthsISO(start, 12)))}
          accentColor={colors.brand}
          // A start date can't be in the future (it would date the savings entry ahead).
          maximumDate={picking === 'start' ? new Date() : undefined}
          onValueChange={(_, d) => {
            if (picking === 'start') setStart(toISODate(d));
            else setCustomDate(toISODate(d));
            setPicking(null);
          }}
          onDismiss={() => setPicking(null)}
        />
      )}

      {preview && (
        <View className="gap-1 rounded-3xl bg-saving/10 p-5">
          <Text className="text-sm font-semibold uppercase tracking-wide text-saving">{preview.title}</Text>
          <Text className="text-3xl font-bold text-ink dark:text-neutral-50">{formatMoney(preview.value, currency)}</Text>
          <Text className="text-base text-neutral-600 dark:text-neutral-300">
            You put in {formatMoney(preview.paid, currency)} · you {info.estimate ? 'could ' : ''}earn{' '}
            <Text className="font-semibold text-income">{formatMoney(preview.value - preview.paid, currency)}</Text>
          </Text>
          {info.estimate && (
            <Text className="pt-1 text-xs text-muted">
              Estimate — market returns change. You can type in the real value any time.
            </Text>
          )}
        </View>
      )}

      {!inv && !info.recurring && <FundingPicker value={funding} onChange={setFunding} />}
      {info.recurring && (
        <Text className="text-xs leading-5 text-muted">
          Each instalment comes out of your spending money on its date — no need to log it. Ones dated before
          you added it here count as already paid.
        </Text>
      )}

      {error && <Text className="text-sm text-expense">{error}</Text>}

      <AppButton label={inv ? 'Save' : 'Add investment'} busy={busy} onPress={saveOnce} />
    </ScrollView>
  );
}

function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      className={`rounded-full px-4 py-2 ${selected ? 'bg-brand' : 'bg-white dark:bg-neutral-800'}`}>
      <Text className={`text-sm font-medium ${selected ? 'text-white' : 'text-neutral-800 dark:text-neutral-200'}`}>{label}</Text>
    </Pressable>
  );
}

function DateButton({ iso, onPress }: { iso: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} className="rounded-2xl bg-white px-4 py-3.5 dark:bg-neutral-800">
      <Text className="text-base text-ink dark:text-neutral-50">
        {fromISODate(iso).toLocaleDateString(undefined, { dateStyle: 'medium' })}
      </Text>
    </Pressable>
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
