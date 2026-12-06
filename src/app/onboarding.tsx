import { Host, Picker, TextInput } from '@expo/ui';
import { type Href, router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, BackHandler, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { showAlert } from '@/components/alert';
import { AppButton } from '@/components/button';
import { Card } from '@/components/card';
import { Icon, type IconName } from '@/components/icon';
import { listInvestments } from '@/db/investments-repo';
import { setSetupBalance } from '@/db/net-worth-repo';
import { setPaydayDay, setPayFrequency, setPayWeekday } from '@/db/plan-repo';
import { addPotMove, listPots, savePot } from '@/db/pots-repo';
import { setSetting } from '@/db/repo';
import { notifyDataChanged, useQuery } from '@/db/store';
import { KIND_INFO } from '@/domain/investments';
import { PAY_FREQUENCIES, PAY_FREQUENCY_HINT, PAY_FREQUENCY_LABEL, WEEKDAYS, type PayFrequency } from '@/domain/pay';
import { Chip } from '@/components/chip';
import { ordinal, toISODate } from '@/lib/dates';
import { CURRENCIES, DEFAULT_CURRENCY, formatMoney, parseMoney } from '@/lib/money';
import { usePalette } from '@/lib/palette';
import { getReminderSettings, setCheckinReminder } from '@/notifications/reminders';
import { biometricErrorMessage, biometricSupport, setBiometricUnlock, useLockState } from '@/security/app-lock';
import { promptDriveConnectResult } from '@/sync/prompts';
import { connectGoogleDrive } from '@/sync/sync';
import { useSaveGuard } from '@/hooks/use-save-guard';

const HOME = '/' as Href;
const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);

type Step = 'welcome' | 'basics' | 'balance' | 'existing' | 'protect' | 'salary';
const ORDER: Step[] = ['welcome', 'basics', 'balance', 'existing', 'protect', 'salary'];

export default function OnboardingScreen() {
  const db = useSQLiteContext();
  const [step, setStep] = useState<Step>('welcome');
  const [currency, setCurrency] = useState<string>(DEFAULT_CURRENCY);
  const [frequency, setFrequency] = useState<PayFrequency>('monthly');
  const next = () => setStep(ORDER[ORDER.indexOf(step) + 1]);
  const back = () => setStep(ORDER[Math.max(0, ORDER.indexOf(step) - 1)]);

  // Android back button: previous step (not "exit the app"). On the first step it behaves normally.
  useEffect(() => {
    if (step === 'welcome') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setStep((s) => ORDER[Math.max(0, ORDER.indexOf(s) - 1)]);
      return true;
    });
    return () => sub.remove();
  }, [step]);

  async function finish(planNow: boolean) {
    await setSetting(db, 'onboarded', '1');
    notifyDataChanged();
    if (planNow) router.replace({ pathname: '/payday', params: { from: 'onboarding' } });
    else router.replace(HOME);
  }

  return (
    <SafeAreaView className="flex-1 bg-canvas">
      {step !== 'welcome' && <Progress step={step} onBack={back} />}
      {step === 'welcome' && <Welcome onStart={next} />}
      {step === 'basics' && (
        <Basics currency={currency} setCurrency={setCurrency} frequency={frequency} setFrequency={setFrequency} onNext={next} />
      )}
      {step === 'balance' && <Balance currency={currency} onNext={next} />}
      {step === 'existing' && <Existing currency={currency} onNext={next} />}
      {step === 'protect' && <Protect onNext={next} />}
      {step === 'salary' && <Salary frequency={frequency} onFinish={finish} />}
    </SafeAreaView>
  );
}

// ── Layout helpers ────────────────────────────────────────────────

function Progress({ step, onBack }: { step: Step; onBack: () => void }) {
  const colors = usePalette();
  const i = ORDER.indexOf(step);
  return (
    <View className="flex-row items-center gap-3 px-5 pt-3">
      <Pressable onPress={onBack} hitSlop={12} accessibilityLabel="Back">
        <Icon name="arrow_back" size={24} color={colors.text} />
      </Pressable>
      <View className="flex-1 flex-row gap-1.5">
        {ORDER.slice(1).map((s, k) => (
          <View key={s} className={`h-1.5 flex-1 rounded-full ${k < i ? 'bg-brand' : 'bg-neutral-200 dark:bg-neutral-800'}`} />
        ))}
      </View>
    </View>
  );
}

function Page({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle?: string;
  children?: ReactNode;
  footer: ReactNode;
}) {
  return (
    <View className="flex-1">
      <ScrollView contentContainerClassName="gap-6 p-6 pt-8" keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <View className="gap-2">
          <Text className="text-3xl font-bold text-ink">{title}</Text>
          {subtitle ? <Text className="text-base leading-6 text-muted">{subtitle}</Text> : null}
        </View>
        {children}
      </ScrollView>
      <View className="gap-2 p-6 pt-2">{footer}</View>
    </View>
  );
}

function MoneyInput({ onChange, placeholder }: { onChange: (t: string) => void; placeholder: string }) {
  const colors = usePalette();
  return (
    <Host matchContents={{ vertical: true }} style={{ width: '100%' }}>
      <TextInput
        defaultValue=""
        onChangeText={onChange}
        placeholder={placeholder}
        keyboardType="decimal-pad"
        style={{ backgroundColor: colors.field, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, width: '100%' }}
        textStyle={{ fontSize: 26, fontWeight: '700', color: colors.text }}
        placeholderTextColor={colors.textMuted}
      />
    </Host>
  );
}

// ── 1. Welcome ────────────────────────────────────────────────────

function Welcome({ onStart }: { onStart: () => void }) {
  const db = useSQLiteContext();
  const colors = usePalette();
  const [busy, setBusy] = useState(false);

  function runSyncTask(task: () => Promise<void>, failTitle: string) {
    setBusy(true);
    Promise.resolve()
      .then(task)
      .catch((e) => showAlert(failTitle, e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false));
  }

  function restore() {
    runSyncTask(async () => {
      const res = await connectGoogleDrive(db);
      promptDriveConnectResult({
        db,
        result: res,
        run: runSyncTask,
        source: 'onboarding',
        onRestored: () => router.replace(HOME),
        onConnectedAsNew: onStart,
      });
    }, 'Couldn’t connect');
  }

  return (
    <View className="flex-1 justify-between p-6">
      <View className="mt-12 gap-4">
        <Text className="text-4xl font-bold text-ink">Vault</Text>
        <Text className="text-2xl font-semibold leading-8 text-ink">
          The first 5 minutes after you get paid decide how the rest goes.
        </Text>
        <Text className="text-base leading-6 text-muted">
          Salary, weekly pay or daily wages — Vault splits what you earn into Needs, Wants and Savings, savings first. Then you live on a
          simple daily budget.
        </Text>
        <View className="mt-4 gap-3">
          {[
            ['50%', 'Needs', 'rent, groceries, bills', '#d97706'],
            ['30%', 'Wants', 'eating out, shopping, fun', '#db2777'],
            ['20%', 'Savings', 'moved aside when you get paid', '#2563eb'],
          ].map(([pct, name, desc, color]) => (
            <View key={name} className="flex-row items-center gap-3">
              <Text className="w-14 text-xl font-bold" style={{ color }}>
                {pct}
              </Text>
              <Text className="text-base text-ink">
                <Text className="font-semibold">{name}</Text> — {desc}
              </Text>
            </View>
          ))}
        </View>
        <Text className="mt-2 text-sm text-muted">Everything stays on your phone, with an optional private backup to Google Drive.</Text>
      </View>
      <View className="gap-3">
        <AppButton label="Get started" onPress={onStart} disabled={busy} />
        <Pressable
          onPress={restore}
          disabled={busy}
          className="flex-row items-center justify-center gap-2 rounded-2xl py-3.5 active:opacity-70">
          {busy ? <ActivityIndicator color={colors.brand} /> : <Icon name="cloud_download" size={20} color={colors.brand} />}
          <Text className="text-base font-semibold text-brand">Used Vault before? Restore from Google Drive</Text>
        </Pressable>
      </View>
    </View>
  );
}

// ── 2. Currency + payday ──────────────────────────────────────────

function Basics({
  currency,
  setCurrency,
  frequency,
  setFrequency,
  onNext,
}: {
  currency: string;
  setCurrency: (c: string) => void;
  frequency: PayFrequency;
  setFrequency: (f: PayFrequency) => void;
  onNext: () => void;
}) {
  const db = useSQLiteContext();
  const colors = usePalette();
  const [payday, setPayday] = useState(1);
  const [weekday, setWeekday] = useState(5);

  async function save() {
    await setSetting(db, 'currency', currency);
    await setPayFrequency(db, frequency);
    await setPaydayDay(db, payday);
    await setPayWeekday(db, weekday);
    notifyDataChanged();
    onNext();
  }

  return (
    <Page title="The basics" footer={<AppButton label="Continue" onPress={save} />}>
      <View className="gap-2">
        <Text className="text-sm font-semibold uppercase tracking-wide text-muted">Currency</Text>
        <Host matchContents style={{ alignSelf: 'flex-start' }} seedColor={colors.brand}>
          <Picker selectedValue={currency} onValueChange={setCurrency}>
            {CURRENCIES.map((c) => (
              <Picker.Item key={c.code} label={c.label} value={c.code} />
            ))}
          </Picker>
        </Host>
      </View>
      <View className="gap-2">
        <Text className="text-sm font-semibold uppercase tracking-wide text-muted">How do you get paid?</Text>
        <View className="flex-row flex-wrap gap-2">
          {PAY_FREQUENCIES.map((f) => (
            <Chip key={f} label={PAY_FREQUENCY_LABEL[f]} selected={f === frequency} onPress={() => setFrequency(f)} />
          ))}
        </View>
        <Text className="text-sm text-muted">{PAY_FREQUENCY_HINT[frequency]}</Text>
      </View>
      {frequency === 'monthly' && (
        <View className="gap-2">
          <Text className="text-sm font-semibold uppercase tracking-wide text-muted">Which day do you get paid?</Text>
          <Host matchContents style={{ alignSelf: 'flex-start' }} seedColor={colors.brand}>
            <Picker selectedValue={payday} onValueChange={setPayday}>
              {DAYS.map((d) => (
                <Picker.Item key={d} label={`${ordinal(d)} of the month`} value={d} />
              ))}
            </Picker>
          </Host>
          <Text className="text-sm text-muted">Your budget runs from payday to payday, not 1st to 31st.</Text>
        </View>
      )}
      {frequency === 'weekly' && (
        <View className="gap-2">
          <Text className="text-sm font-semibold uppercase tracking-wide text-muted">Which day do you get paid?</Text>
          <View className="flex-row flex-wrap gap-2">
            {WEEKDAYS.map((name, d) => (
              <Chip key={name} label={name.slice(0, 3)} selected={d === weekday} onPress={() => setWeekday(d)} />
            ))}
          </View>
          <Text className="text-sm text-muted">Your budget runs week by week, from payday to payday.</Text>
        </View>
      )}
      {(frequency === 'daily' || frequency === 'irregular') && (
        <Text className="text-sm text-muted">
          No payday needed. Vault budgets only the money you’ve actually earned, and suggests what to save each time
          you log pay.
        </Text>
      )}
    </Page>
  );
}

// ── 3. Money you have now ─────────────────────────────────────────

function Balance({ currency, onNext }: { currency: string; onNext: () => void }) {
  const db = useSQLiteContext();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const amount = text.trim() === '0' ? 0 : parseMoney(text);
    if (amount === null) return setError('Enter the amount, like 40000 — or tap Skip.');
    await setSetupBalance(db, amount);
    notifyDataChanged();
    onNext();
  }

  return (
    <Page
      title="How much do you have right now?"
      subtitle="Add up your bank balance and the cash in your wallet. Don’t include savings or FDs — those come next."
      footer={
        <>
          <AppButton label={parseMoney(text) ? `Continue with ${formatMoney(parseMoney(text)!, currency)}` : 'Continue'} onPress={save} />
          <AppButton variant="text" label="Skip for now" onPress={onNext} />
        </>
      }>
      <MoneyInput
        placeholder="Bank + wallet today"
        onChange={(t) => {
          setText(t);
          setError(null);
        }}
      />
      {error && <Text className="text-sm text-expense">{error}</Text>}
      <Text className="text-sm leading-5 text-muted">
        This makes “Total money” match your bank from day one. You can change it later from the Savings tab.
      </Text>
    </Page>
  );
}

// ── 4. Existing savings & investments ─────────────────────────────

function Existing({ currency, onNext }: { currency: string; onNext: () => void }) {
  const { busy, guard } = useSaveGuard();
  const db = useSQLiteContext();
  const colors = usePalette();
  const { data: pots } = useQuery('pots', (d) => listPots(d));
  const { data: investments } = useQuery('investments:setup', (d) => listInvestments(d));
  const [name, setName] = useState('');
  const [amountText, setAmountText] = useState('');
  const [formKey, setFormKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const fmt = (m: number) => formatMoney(m, currency);

  const addPotOnce = guard(addPot);

  async function addPot() {
    const amount = parseMoney(amountText);
    if (!name.trim()) return setError('Name it, like “SBI savings” or “Cash at home”.');
    if (amount === null) return setError('Enter how much is in it.');
    const id = await savePot(db, { name: name.trim(), emoji: '🏦', rate_bp: 0, compounding: 'quarterly' });
    await addPotMove(db, { kind: 'set', pot_id: id, amount, date: toISODate(new Date()), note: 'Starting balance' });
    notifyDataChanged();
    setName('');
    setAmountText('');
    setError(null);
    setFormKey((k) => k + 1);
  }

  const added = (pots?.length ?? 0) + (investments?.length ?? 0);

  return (
    <Page
      title="Savings & investments you already have"
      subtitle="Money set aside somewhere — a savings account, cash at home — and any FDs, RDs or funds."
      footer={
        <>
          <AppButton label="Continue" onPress={onNext} />
          {!added && <AppButton variant="text" label="I don’t have any yet" onPress={onNext} />}
        </>
      }>
      {added > 0 && (
        <Card className="overflow-hidden">
          {pots?.map((p, i) => (
            <Row key={`p${p.id}`} first={i === 0} emoji={p.emoji} name={p.name} detail="Savings account" value={fmt(p.summary.balance)} />
          ))}
          {investments?.map((inv, i) => (
            <Row
              key={`i${inv.id}`}
              first={!pots?.length && i === 0}
              emoji={KIND_INFO[inv.kind].emoji}
              name={inv.name}
              detail={KIND_INFO[inv.kind].label}
              value={fmt(inv.summary.value)}
            />
          ))}
        </Card>
      )}

      <Card className="gap-3 p-4">
        <Text className="text-base font-bold text-ink">Add a savings account</Text>
        <Host key={`n${formKey}`} matchContents={{ vertical: true }} style={{ width: '100%' }}>
          <TextInput
            defaultValue=""
            onChangeText={(t) => {
              setName(t);
              setError(null);
            }}
            placeholder="Where — e.g. SBI savings"
            style={{ backgroundColor: colors.background, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, width: '100%' }}
            textStyle={{ fontSize: 17, color: colors.text }}
            placeholderTextColor={colors.textMuted}
          />
        </Host>
        <Host key={`a${formKey}`} matchContents={{ vertical: true }} style={{ width: '100%' }}>
          <TextInput
            defaultValue=""
            onChangeText={(t) => {
              setAmountText(t);
              setError(null);
            }}
            placeholder="How much is in it"
            keyboardType="decimal-pad"
            style={{ backgroundColor: colors.background, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, width: '100%' }}
            textStyle={{ fontSize: 17, color: colors.text }}
            placeholderTextColor={colors.textMuted}
          />
        </Host>
        {error && <Text className="text-sm text-expense">{error}</Text>}
        <AppButton label="Add account" variant="outlined" icon="add" busy={busy} onPress={addPotOnce} />
      </Card>

      <Pressable
        onPress={() => router.push('/investment-edit')}
        className="flex-row items-center gap-3 rounded-3xl bg-white p-4 active:opacity-70 dark:bg-neutral-900">
        <View className="h-11 w-11 items-center justify-center rounded-2xl bg-brand-soft">
          <Icon name="account_balance" size={22} color={colors.brand} />
        </View>
        <View className="flex-1">
          <Text className="text-base font-bold text-ink">Add an FD, RD or fund</Text>
          <Text className="text-sm text-muted">With its interest rate — Vault tracks what it’s worth.</Text>
        </View>
        <Icon name="chevron_right" size={22} color={colors.textMuted} />
      </Pressable>
    </Page>
  );
}

function Row({ first, emoji, name, detail, value }: { first: boolean; emoji: string; name: string; detail: string; value: string }) {
  return (
    <View className={`flex-row items-center gap-3 px-4 py-3 ${first ? '' : 'border-t border-neutral-100 dark:border-neutral-800'}`}>
      <Text className="text-xl">{emoji}</Text>
      <View className="flex-1">
        <Text className="text-base font-semibold text-ink" numberOfLines={1}>
          {name}
        </Text>
        <Text className="text-xs text-muted">{detail}</Text>
      </View>
      <Text className="text-base font-bold tabular-nums text-ink">{value}</Text>
    </View>
  );
}

// ── 5. Notifications & app lock ───────────────────────────────────

function Protect({ onNext }: { onNext: () => void }) {
  const db = useSQLiteContext();
  const lock = useLockState();
  const { data: reminders } = useQuery('reminder', getReminderSettings);
  const { data: bio } = useQuery('biometric-support', () => biometricSupport());

  async function enableReminders() {
    const ok = await setCheckinReminder(db, true);
    if (!ok) showAlert('Notifications are off', 'You can allow them later in Android settings → Apps → Vault.');
    notifyDataChanged();
  }

  return (
    <Page
      title="Stay on track, stay private"
      subtitle="Both are optional — you can change them any time in Settings."
      footer={<AppButton label="Continue" onPress={onNext} />}>
      <Choice
        icon="notifications_active"
        title="Smart reminders"
        text="Your daily budget each morning, a nudge to log spends, streak savers, and alerts when spending runs high. Max 3 a day."
        done={reminders?.enabled ?? false}
        doneText="Reminders on"
        action="Turn on"
        onPress={enableReminders}
      />
      <Choice
        icon="lock"
        title="App lock"
        text="Ask for a PIN every time Vault opens, so no one else sees your money."
        done={lock.enabled}
        doneText="PIN set"
        action="Set a PIN"
        onPress={() => router.push('/app-lock')}
      />
      {lock.enabled && bio === 'ready' && (
        <Choice
          icon="fingerprint"
          title="Fingerprint"
          text="Unlock with your fingerprint instead of typing the PIN."
          done={lock.biometric}
          doneText="Fingerprint on"
          action="Use fingerprint"
          onPress={async () => {
            const res = await setBiometricUnlock(true);
            const reason = res.ok ? null : biometricErrorMessage(res.error);
            if (reason) showAlert('Fingerprint not turned on', reason);
          }}
        />
      )}
    </Page>
  );
}

function Choice({
  icon,
  title,
  text,
  done,
  doneText,
  action,
  onPress,
}: {
  icon: IconName;
  title: string;
  text: string;
  done: boolean;
  doneText: string;
  action: string;
  onPress: () => void;
}) {
  const colors = usePalette();
  return (
    <Card className="gap-3 p-5">
      <View className="flex-row items-center gap-3">
        <View className="h-11 w-11 items-center justify-center rounded-2xl bg-brand-soft">
          <Icon name={icon} size={22} color={colors.brand} />
        </View>
        <Text className="flex-1 text-lg font-bold text-ink">{title}</Text>
      </View>
      <Text className="text-sm leading-5 text-muted">{text}</Text>
      {done ? (
        <View className="flex-row items-center gap-1.5">
          <Icon name="check_circle" size={20} color="#16a34a" />
          <Text className="text-base font-semibold text-income">{doneText}</Text>
        </View>
      ) : (
        <AppButton label={action} variant="outlined" onPress={onPress} />
      )}
    </Card>
  );
}

// ── 6. This month's salary ────────────────────────────────────────

function Salary({ frequency, onFinish }: { frequency: PayFrequency; onFinish: (planNow: boolean) => void }) {
  if (frequency !== 'monthly') {
    return (
      <Page
        title="Set your savings share"
        subtitle="Choose how every pay is split into Needs, Wants and Savings. Each time you log pay, Vault offers to put the savings part aside first."
        footer={
          <>
            <AppButton label="Set it up now" onPress={() => onFinish(true)} />
            <AppButton variant="text" label="Later — use 50 / 30 / 20" onPress={() => onFinish(false)} />
          </>
        }
      />
    );
  }
  return (
    <Page
      title="Got this month’s salary?"
      subtitle="Plan it now: Vault moves your savings aside first and works out how much you can spend each day until next payday."
      footer={
        <>
          <AppButton label="Plan my salary now" onPress={() => onFinish(true)} />
          <AppButton variant="text" label="Later — I’ll do it on payday" onPress={() => onFinish(false)} />
        </>
      }
    />
  );
}
