import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { getInvestment, removeInvestment, removeTopUp, renewInvestment } from '@/db/investments-repo';
import { notifyDataChanged, useQuery } from '@/db/store';
import { COMPOUNDING_LABEL, flowsUntil, formatRate, KIND_INFO } from '@/domain/investments';
import { useCurrency } from '@/hooks/use-currency';
import { fromISODate, toISODate } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { showAlert, type AlertButton } from '@/components/alert';
import { AppButton } from '@/components/button';

const longDate = (iso: string) => fromISODate(iso).toLocaleDateString(undefined, { dateStyle: 'medium' });

export default function InvestmentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const db = useSQLiteContext();
  const currency = useCurrency();
  const { data: inv } = useQuery(`investment:${id}`, (d) => getInvestment(d, Number(id)));
  const fmt = (minor: number) => formatMoney(minor, currency);

  if (inv === undefined) return null;
  if (inv === null) {
    return (
      <View className="flex-1 items-center justify-center bg-canvas dark:bg-neutral-950">
        <Text className="text-base text-muted">This investment was removed.</Text>
      </View>
    );
  }

  const info = KIND_INFO[inv.kind];
  const closed = inv.status === 'closed';
  // Closed with a real amount: show that, not the estimate.
  const s =
    closed && inv.received !== null
      ? { ...inv.summary, value: inv.received, gain: inv.received - inv.summary.invested }
      : inv.summary;
  const today = toISODate(new Date());
  const paidCount = info.recurring ? flowsUntil({ ...inv }, [], today).length : 0;
  const gainPct = s.invested > 0 ? ((s.gain / s.invested) * 100).toFixed(1) : '0';

  function confirmClose() {
    const toClose = () => router.push({ pathname: '/investment-close', params: { id: String(inv!.id) } });
    // Only a matured FD/RD can be renewed — otherwise go straight to "How much did you get back?".
    if (!(s.matured && info.maturity === 'required')) return toClose();
    const buttons: AlertButton[] = [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Renew',
        onPress: async () => {
          const newId = await renewInvestment(db, inv!);
          notifyDataChanged();
          router.replace({ pathname: '/investment', params: { id: String(newId) } });
        },
      },
      { text: 'Close', style: 'destructive', onPress: toClose },
    ];
    showAlert(
      `${inv!.name} has matured`,
      `It’s worth ${fmt(s.value)}. Renew it for another term, or close it and take the money.`,
      buttons,
      { icon: 'savings', tone: 'brand' },
    );
  }

  function confirmDelete() {
    const hasLinked =
      inv!.saving_tx_id !== null ||
      inv!.funding_move_id !== null ||
      inv!.payout_tx_id !== null ||
      inv!.topUps.some((t) => t.transaction_id !== null || t.funding_move_id !== null);

    const runDelete = async (undoFunding: boolean) => {
      await removeInvestment(db, inv!.id, { undoFunding });
      notifyDataChanged();
      router.back();
    };

    if (!hasLinked) {
      showAlert(`Delete “${inv!.name}”?`, 'This cannot be undone.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => runDelete(false) },
      ]);
      return;
    }

    showAlert(`Delete “${inv!.name}”?`, 'Also remove the savings, account withdrawal or interest entries it created?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Keep history', onPress: () => runDelete(false) },
      { text: 'Undo everything', style: 'destructive', onPress: () => runDelete(true) },
    ]);
  }

  function confirmRemoveTopUp(topUpId: number, amount: number) {
    showAlert(
      `Remove ${fmt(amount)}?`,
      'Undoes it completely — including the savings entry or account withdrawal it made — as if it never happened.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            await removeTopUp(db, topUpId);
            notifyDataChanged();
          },
        },
      ],
    );
  }

  return (
    <>
      <Stack.Screen options={{ title: `${info.emoji} ${inv.name}` }} />
      <ScrollView className="flex-1 bg-canvas dark:bg-neutral-950" contentContainerClassName="gap-4 p-5 pb-16">
        <View className="gap-1 rounded-3xl bg-white card-shadow p-5 dark:bg-neutral-900">
          <Text className="text-sm font-semibold uppercase tracking-wide text-muted">
            {closed
              ? `Closed ${inv.closed_at ? longDate(inv.closed_at) : ''}`
              : info.estimate
                ? 'Worth today (estimate)'
                : 'Worth today'}
          </Text>
          <Text className="text-4xl font-bold text-ink dark:text-neutral-50">{fmt(s.value)}</Text>
          <Text className={`text-base font-semibold ${s.gain >= 0 ? 'text-income' : 'text-expense'}`}>
            {s.gain >= 0 ? '+' : '−'}
            {fmt(Math.abs(s.gain))} ({gainPct}%) {s.gain >= 0 ? 'earned' : 'down'}
          </Text>
          <Text className="text-sm text-muted">You put in {fmt(s.invested)}</Text>

          {inv.maturity_date && s.progress !== null && (
            <View className="gap-2 pt-4">
              <View className="h-2.5 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                <View
                  className={`h-2.5 rounded-full ${s.matured ? 'bg-income' : 'bg-saving'}`}
                  style={{ width: `${Math.max(3, s.progress)}%` }}
                />
              </View>
              <Text className="text-sm text-neutral-600 dark:text-neutral-300">
                {s.matured
                  ? `Matured on ${longDate(inv.maturity_date)}`
                  : `Matures ${longDate(inv.maturity_date)} · ${s.daysToMaturity} day${s.daysToMaturity === 1 ? '' : 's'} to go`}
              </Text>
              {!s.matured && s.maturityValue !== null && (
                <Text className="text-base text-ink dark:text-neutral-50">
                  At maturity: <Text className="font-bold">{fmt(s.maturityValue)}</Text>
                  {s.investedAtMaturity !== null && (
                    <Text className="text-income"> (+{fmt(s.maturityValue - s.investedAtMaturity)})</Text>
                  )}
                </Text>
              )}
            </View>
          )}
        </View>

        {s.matured && !closed && (
          <View className="gap-3 rounded-3xl bg-income/10 p-5">
            <Text className="text-base font-semibold text-ink dark:text-neutral-50">
              🎉 This has matured. Renew it for another term, or close it and take the money.
            </Text>
            <AppButton color="#16a34a" label="Renew or close" onPress={confirmClose} />
          </View>
        )}

        <View className="gap-3 rounded-3xl bg-white card-shadow p-5 dark:bg-neutral-900">
          <Detail label="Type" value={info.label} />
          {info.recurring && <Detail label="Monthly instalment" value={`${fmt(inv.amount)} · ${paidCount} paid`} />}
          <Detail label={info.estimate ? 'Expected return' : 'Interest rate'} value={`${formatRate(inv.rate_bp)} a year`} />
          <Detail label="Interest added" value={COMPOUNDING_LABEL[inv.compounding]} />
          <Detail label="Started" value={longDate(inv.start_date)} />
          {inv.current_value !== null && inv.value_date && (
            <Detail label="Value you entered" value={`${fmt(inv.current_value)} on ${longDate(inv.value_date)}`} />
          )}
        </View>

        {info.estimate && !closed && (
          <Text className="px-1 text-sm text-muted">
            Market-linked, so this is an estimate at {formatRate(inv.rate_bp)} a year. Type in the real value whenever you check
            your app or statement.
          </Text>
        )}
        <Text className="px-1 text-xs text-muted">Amounts are before tax (TDS not deducted).</Text>

        {inv.topUps.length > 0 && (
          <View className="gap-2 rounded-3xl bg-white card-shadow p-5 dark:bg-neutral-900">
            <Text className="text-sm font-semibold uppercase tracking-wide text-muted">Money added</Text>
            {inv.topUps.map((t) => (
              <Pressable
                key={t.id}
                onLongPress={() => confirmRemoveTopUp(t.id, t.amount)}
                accessibilityHint="Long-press to remove this top-up"
                accessibilityActions={[{ name: 'longpress', label: 'Remove top-up' }]}
                onAccessibilityAction={(e) => e.nativeEvent.actionName === 'longpress' && confirmRemoveTopUp(t.id, t.amount)}
                className="flex-row justify-between py-1">
                <Text className="text-base text-neutral-700 dark:text-neutral-300">{longDate(t.date)}</Text>
                <Text className="text-base font-semibold text-saving">+{fmt(t.amount)}</Text>
              </Pressable>
            ))}
            <Text className="text-xs text-muted">Long-press an entry to remove it.</Text>
          </View>
        )}

        {!closed && (
          <View className="gap-2">
            {info.topUps && (
              <AppButton
                color="#2563eb"
                label="+ Add money"
                onPress={() => router.push({ pathname: '/investment-add', params: { id: String(inv.id), mode: 'add' } })}
              />
            )}
            {(info.estimate || inv.kind === 'savings') && (
              <AppButton
                color="#2563eb"
                variant="outlined"
                label="Update current value"
                onPress={() => router.push({ pathname: '/investment-add', params: { id: String(inv.id), mode: 'value' } })}
              />
            )}
            <AppButton
              variant="outlined"
              label="Edit"
              onPress={() => router.push({ pathname: '/investment-edit', params: { id: String(inv.id) } })}
            />
            {!s.matured && <AppButton variant="text" label="Withdraw / close" onPress={confirmClose} />}
          </View>
        )}

        <AppButton color="#e11d48" variant="text" label="Delete investment" onPress={confirmDelete} />
      </ScrollView>
    </>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row justify-between gap-4">
      <Text className="text-base text-muted">{label}</Text>
      <Text className="flex-1 text-right text-base font-medium text-ink dark:text-neutral-50">{value}</Text>
    </View>
  );
}
