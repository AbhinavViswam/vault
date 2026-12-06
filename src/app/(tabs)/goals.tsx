import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppButton } from '@/components/button';
import { InfoButton } from '@/components/info-button';
import { getFirstLogDate } from '@/db/checklist-repo';
import { daysBetween } from '@/domain/budget';
import { Card } from '@/components/card';
import { ChoiceSheet } from '@/components/list';
import { assignUnassigned, listPots, unassignedSavings, type PotView } from '@/db/pots-repo';
import { notifyDataChanged , useQuery } from '@/db/store';
import { GrowthLine } from '@/components/charts';
import { useFloatingBarHeight } from '@/components/floating-tab-bar';
import { listMonthlySavings } from '@/db/daily-repo';
import { Icon, type IconName } from '@/components/icon';
import { ScreenTitle, SectionTitle, SettingsButton } from '@/components/screen-title';
import { listGoals, type GoalWithSaved } from '@/db/goals-repo';
import { listInvestments, portfolioTotals, type InvestmentView } from '@/db/investments-repo';
import { getNetWorth } from '@/db/net-worth-repo';

import { cumulativeByMonth } from '@/domain/charts';
import { formatRate, KIND_INFO } from '@/domain/investments';
import { goalProgress } from '@/domain/planning';
import { useCurrency } from '@/hooks/use-currency';
import { fromISODate, toISODate } from '@/lib/dates';
import { formatCompact, formatMoney } from '@/lib/money';
import { TYPE_COLOR, usePalette } from '@/lib/palette';
import { MoneySheet } from '@/components/money-sheet';

export default function SavingsScreen() {
  const currency = useCurrency();
  const colors = usePalette();
  const { data: goals } = useQuery('goals', listGoals);
  const { data: investments } = useQuery(`investments:${toISODate(new Date())}`, (db) => listInvestments(db));

  const { data: worth } = useQuery(`networth:${toISODate(new Date())}`, getNetWorth);
  const { data: monthly } = useQuery('savings:monthly', listMonthlySavings);
  const { data: firstLog } = useQuery('firstLogDate', getFirstLogDate);
  const { data: pots } = useQuery(`pots:${toISODate(new Date())}`, (db) => listPots(db));
  const { data: unassigned } = useQuery('pots:unassigned', unassignedSavings);
  const tabBarHeight = useFloatingBarHeight();
  const [showMoney, setShowMoney] = useState(false); // exact amounts + breakdown
  const portfolio = portfolioTotals(investments ?? []);
  const gain = portfolio.value - portfolio.invested;

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-canvas dark:bg-neutral-950">
      <ScrollView contentContainerClassName="gap-4" contentContainerStyle={{ paddingBottom: tabBarHeight + 24 }}>
        <ScreenTitle title="Savings" right={<SettingsButton />} />

        {/* Total money */}
        {worth && (
          <Card className="mx-5 gap-4 p-5">
            <View>
              <View className="flex-row items-center gap-1.5">
                <Text className="text-sm font-medium text-muted">Total money</Text>
                <InfoButton
                  title="Total money"
                  text="Everything you have: spending money + savings + investments. Tap any of the three boxes for exact amounts, account by account."
                />
              </View>
              <Text className="text-4xl font-bold tabular-nums text-ink">
                {worth.total < 0 ? '−' : ''}
                {formatMoney(Math.abs(worth.total), currency)}
              </Text>
              {portfolio.invested > 0 && (
                <Text className={`text-sm font-semibold ${gain >= 0 ? 'text-income' : 'text-expense'}`}>
                  {gain >= 0 ? '+' : '−'}
                  {formatMoney(Math.abs(gain), currency)} earned on investments
                </Text>
              )}
            </View>
            <View className="flex-row gap-2">
              <MiniStat
                icon="account_balance_wallet"
                label="Spending money"
                value={`${worth.inHand < 0 ? '−' : ''}${formatCompact(Math.abs(worth.inHand), currency)}`}
                color={TYPE_COLOR.income}
                onPress={() => setShowMoney(true)}
              />
              <MiniStat
                icon="savings"
                label="Savings"
                value={formatCompact(worth.savings, currency)}
                color={TYPE_COLOR.saving}
                onPress={() => setShowMoney(true)}
              />
              <MiniStat
                icon="trending_up"
                label="Invested"
                value={formatCompact(worth.investments, currency)}
                color={colors.brand}
                onPress={() => setShowMoney(true)}
              />
            </View>
            {worth.opening === null && (
              <Pressable
                onPress={() => router.push('/balance')}
                className="flex-row items-center gap-3 rounded-2xl bg-brand-soft p-3.5 active:opacity-70">
                <Icon name="add_card" size={22} color={colors.brand} />
                <Text className="flex-1 text-sm leading-5 text-ink">
                  Had money before you started using Vault? <Text className="font-semibold text-brand">Add it</Text> so
                  the total matches your bank.
                </Text>
              </Pressable>
            )}
            <AppButton
              label="Put money into savings"
              icon="savings"
              onPress={() => router.push({ pathname: '/transaction', params: { type: 'saving' } })}
            />
          </Card>
        )}

        {/* Where it's kept */}
        {pots && unassigned && <PotsSection pots={pots} unassigned={unassigned.total} currency={currency} />}

        {/* Growth */}
        {monthly && monthly.length > 0 && firstLog && daysBetween(firstLog, toISODate(new Date())) >= 7 && (
          <Card className="mx-5 gap-2 p-4">
            <Text className="text-base font-bold text-ink dark:text-neutral-50">Savings over time</Text>
            <GrowthLine
              points={cumulativeByMonth(monthly, toISODate(new Date()).slice(0, 7), chartMonths(monthly[0].month)).map((m) => ({
                label: new Date(Number(m.month.slice(0, 4)), Number(m.month.slice(5)) - 1, 1).toLocaleDateString(undefined, {
                  month: 'short',
                  year: 'numeric',
                }),
                value: m.total,
              }))}
              format={(m) => formatMoney(m, currency)}
            />
            <Text className="text-xs text-muted">Total put aside in Savings, month by month. Tap or drag to explore.</Text>
          </Card>
        )}

        {/* Goals */}
        <View className="gap-3">
          <SectionTitle
            title="Goals"
            info="Something you’re saving for — a trip, a bike, an emergency fund — with a target amount."
            right={<AddLink label="New goal" onPress={() => router.push('/goal')} />} />
          {goals && goals.length === 0 && (
            <EmptyCard icon="flag" label="Add your first goal" onPress={() => router.push('/goal')} />
          )}
          {goals?.map((g) => <GoalCard key={g.id} goal={g} currency={currency} />)}
        </View>

        {/* Investments */}
        <View className="gap-3">
          <SectionTitle
            title="Investments"
            info="FDs, RDs, PPF, mutual funds, gold. Vault shows what they’re worth today."
            right={<AddLink label="Add" onPress={() => router.push('/investment-edit')} />}
          />
          {investments && investments.length === 0 && (
            <EmptyCard icon="account_balance" label="Add your first investment" onPress={() => router.push('/investment-edit')} />
          )}
          {investments && investments.length > 0 && (
            <Card className="mx-5 overflow-hidden">
              {investments.map((i, idx) => (
                <InvestmentRow key={i.id} inv={i} currency={currency} first={idx === 0} />
              ))}
            </Card>
          )}
        </View>
      </ScrollView>
      {worth && (
        <MoneySheet
          visible={showMoney}
          onClose={() => setShowMoney(false)}
          worth={worth}
          pots={pots ?? []}
          investments={investments ?? []}
          currency={currency}
        />
      )}
    </SafeAreaView>
  );
}

function MiniStat({
  icon,
  label,
  value,
  color,
  onPress,
}: {
  icon: IconName;
  label: string;
  value: string;
  color: string;
  onPress?: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      className="flex-1 gap-2 rounded-2xl bg-canvas p-3 active:opacity-70 dark:bg-neutral-800">
      <View className="h-8 w-8 items-center justify-center rounded-xl" style={{ backgroundColor: `${color}1f` }}>
        <Icon name={icon} size={18} color={color} />
      </View>
      <View>
        <View className="flex-row items-center gap-0.5">
          <Text className="text-xs text-muted">{label}</Text>
          {onPress && <Icon name="chevron_right" size={14} color={color} />}
        </View>
        <Text className="text-base font-bold tabular-nums text-ink" numberOfLines={1} adjustsFontSizeToFit>
          {value}
        </Text>
      </View>
    </Pressable>
  );
}

function AddLink({ label, onPress }: { label: string; onPress: () => void }) {
  const colors = usePalette();
  return (
    <Pressable onPress={onPress} hitSlop={8} className="flex-row items-center gap-0.5 active:opacity-60">
      <Icon name="add" size={18} color={colors.brand} />
      <Text className="text-sm font-semibold text-brand">{label}</Text>
    </Pressable>
  );
}

/** Empty section: one small line — the ⓘ on the section title explains what it's for. */
function EmptyCard({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const colors = usePalette();
  return (
    <Card onPress={onPress} className="mx-5 flex-row items-center gap-3 px-4 py-3.5">
      <Icon name={icon} size={20} color={colors.brand} />
      <Text className="flex-1 text-sm font-semibold text-brand">{label}</Text>
      <Icon name="chevron_right" size={18} color={colors.brand} />
    </Card>
  );
}

function GoalCard({ goal, currency }: { goal: GoalWithSaved; currency: string }) {
  const p = goalProgress(goal.target, goal.saved, goal.target_date, toISODate(new Date()));
  const barColor = p.done ? TYPE_COLOR.income : TYPE_COLOR.saving;
  return (
    <Card onPress={() => router.push({ pathname: '/goal', params: { id: String(goal.id) } })} className="mx-5 gap-3 p-4">
      <View className="flex-row items-center gap-3">
        <View className="h-12 w-12 items-center justify-center rounded-2xl bg-saving/10">
          <Text className="text-2xl">{goal.emoji}</Text>
        </View>
        <View className="flex-1">
          <Text className="text-base font-bold text-ink dark:text-neutral-50" numberOfLines={1}>
            {goal.name}
          </Text>
          <Text className="text-sm text-muted">
            {formatMoney(goal.saved, currency)} of {formatMoney(goal.target, currency)}
          </Text>
        </View>
        <Text className="text-xl font-bold tabular-nums" style={{ color: barColor }}>
          {p.percent}%
        </Text>
      </View>

      <View className="h-2.5 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
        <View
          className="h-2.5 rounded-full"
          style={{ width: `${Math.max(p.percent > 0 ? 3 : 0, p.percent)}%`, backgroundColor: barColor }}
        />
      </View>

      <View className="flex-row items-center justify-between gap-3">
        <Text className="flex-1 text-xs text-muted">
          {p.done
            ? 'Goal reached 🎉'
            : p.perMonth
              ? `${formatMoney(p.perMonth, currency)}/month to make it by ${fromISODate(goal.target_date!).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}`
              : `${formatMoney(p.remaining, currency)} to go`}
        </Text>
        <Pressable
          hitSlop={8}
          onPress={() => router.push({ pathname: '/goal-add', params: { id: String(goal.id) } })}
          className="flex-row items-center gap-1 rounded-full bg-saving px-3.5 py-2 active:opacity-70">
          <Icon name="add" size={16} color="#ffffff" />
          <Text className="text-sm font-semibold text-white">Add</Text>
        </Pressable>
      </View>
    </Card>
  );
}

function InvestmentRow({ inv, currency, first }: { inv: InvestmentView; currency: string; first: boolean }) {
  const info = KIND_INFO[inv.kind];
  const s = inv.summary;
  const status = s.matured
    ? 'Matured — renew or close'
    : s.daysToMaturity !== null
      ? `Matures in ${s.daysToMaturity} day${s.daysToMaturity === 1 ? '' : 's'}`
      : `${info.estimate ? 'Expected' : 'Earning'} ${formatRate(inv.rate_bp)} a year`;
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/investment', params: { id: String(inv.id) } })}
      className={`gap-2.5 px-4 py-3.5 active:bg-neutral-50 dark:active:bg-neutral-800 ${
        first ? '' : 'border-t border-neutral-100 dark:border-neutral-800'
      }`}>
      <View className="flex-row items-center gap-3">
        <View className="h-11 w-11 items-center justify-center rounded-2xl bg-brand-soft dark:bg-brand/25">
          <Text className="text-xl">{info.emoji}</Text>
        </View>
        <View className="flex-1">
          <Text className="text-base font-semibold text-ink dark:text-neutral-50" numberOfLines={1}>
            {inv.name}
          </Text>
          <Text className={`text-xs ${s.matured ? 'font-semibold text-income' : 'text-muted'}`} numberOfLines={1}>
            {info.label} · {formatRate(inv.rate_bp)} · {status}
          </Text>
        </View>
        <View className="items-end">
          <Text className="text-base font-bold tabular-nums text-ink dark:text-neutral-50">
            {formatMoney(s.value, currency)}
          </Text>
          <Text className={`text-xs font-semibold ${s.gain >= 0 ? 'text-income' : 'text-expense'}`}>
            {s.gain >= 0 ? '+' : '−'}
            {formatMoney(Math.abs(s.gain), currency)}
          </Text>
        </View>
      </View>
      {s.progress !== null && (
        <View className="ml-14 h-1.5 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
          <View
            className={`h-1.5 rounded-full ${s.matured ? 'bg-income' : 'bg-brand'}`}
            style={{ width: `${Math.max(3, s.progress)}%` }}
          />
        </View>
      )}
    </Pressable>
  );
}

/** Months to chart: from the month before your first saving up to now (2–12). */
function chartMonths(firstMonth: string) {
  const now = new Date();
  const [y, m] = firstMonth.split('-').map(Number);
  const since = (now.getFullYear() - y) * 12 + (now.getMonth() + 1 - m);
  return Math.min(12, Math.max(2, since + 2));
}

function PotsSection({ pots, unassigned, currency }: { pots: PotView[]; unassigned: number; currency: string }) {
  const db = useSQLiteContext();
  const colors = usePalette();
  const [assigning, setAssigning] = useState(false);
  return (
    <View className="gap-3">
      <SectionTitle
        title="Where it’s kept"
        info="Your savings accounts — a bank account, cash at home, a wallet app. Update to the real balance any time."
        right={<AddLink label="New account" onPress={() => router.push('/pot-edit')} />} />
      {pots.length === 0 ? (
        <EmptyCard icon="savings" label="Add your first savings account" onPress={() => router.push('/pot-edit')} />
      ) : (
        <Card className="mx-5 overflow-hidden">
          {pots.map((p, i) => (
            <Pressable
              key={p.id}
              onPress={() => router.push({ pathname: '/pot', params: { id: String(p.id) } })}
              className={`flex-row items-center gap-3 px-4 py-3.5 active:bg-neutral-50 dark:active:bg-neutral-800 ${i ? 'border-t border-neutral-100 dark:border-neutral-800' : ''}`}>
              <View className="h-11 w-11 items-center justify-center rounded-2xl bg-saving/10">
                <Text className="text-xl">{p.emoji}</Text>
              </View>
              <View className="flex-1">
                <Text className="text-base font-semibold text-ink" numberOfLines={1}>
                  {p.name}
                </Text>
                <Text className="text-xs text-muted">
                  {p.rate_bp > 0 ? `Earning ${formatRate(p.rate_bp)} · +${formatMoney(p.summary.interest, currency)} interest` : 'No interest'}
                </Text>
              </View>
              <Text className="text-base font-bold tabular-nums text-ink">{formatMoney(p.summary.balance, currency)}</Text>
            </Pressable>
          ))}
        </Card>
      )}
      {unassigned > 0 && pots.length > 0 && (
        <Pressable
          onPress={() => setAssigning(true)}
          className="mx-5 flex-row items-center gap-3 rounded-2xl border border-dashed border-neutral-300 p-4 active:opacity-70 dark:border-neutral-700">
          <Icon name="move_down" size={22} color={colors.brand} />
          <Text className="flex-1 text-sm text-muted">
            {formatMoney(unassigned, currency)} of savings isn’t in an account yet
          </Text>
          <Text className="text-sm font-semibold text-brand">Assign</Text>
        </Pressable>
      )}
      <ChoiceSheet
        visible={assigning}
        title={`Put ${formatMoney(unassigned, currency)} into…`}
        options={pots.map((p) => ({ value: p.id, label: `${p.emoji} ${p.name}` }))}
        value={-1}
        onSelect={async (id) => {
          await assignUnassigned(db, id);
          notifyDataChanged();
        }}
        onClose={() => setAssigning(false)}
      />
    </View>
  );
}
