import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BillRow } from '@/components/bill-row';
import { Card, CARD_SHADOW } from '@/components/card';
import { BucketDonut } from '@/components/charts';
import { AddFab } from '@/components/fab';
import { useFloatingBarHeight } from '@/components/floating-tab-bar';
import { Icon } from '@/components/icon';
import { InfoButton } from '@/components/info-button';
import { PeriodSheet } from '@/components/period-sheet';
import { ScreenTitle, SectionTitle, SettingsButton } from '@/components/screen-title';
import { TransactionRow } from '@/components/transaction-row';
import { listBillOccurrences } from '@/db/bills-repo';
import { getBucketTotals, getPeriodPlan } from '@/db/plan-repo';
import { getCategoryBreakdown, getTotals, listTransactions } from '@/db/repo';
import { useQuery } from '@/db/store';
import { BUCKETS, BUCKET_LABEL } from '@/db/types';
import { dailyAllowance, daysLeft, formatCycle, savingsRate, splitAmounts } from '@/domain/budget';
import { budgetDays, isEarned, payWords } from '@/domain/pay';
import { useCurrency } from '@/hooks/use-currency';
import { useCycle } from '@/hooks/use-cycle';
import { categoryStyle } from '@/lib/category-style';
import { toISODate } from '@/lib/dates';
import { formatCompact, formatMoney } from '@/lib/money';
import { BUCKET_COLOR, TYPE_COLOR, usePalette } from '@/lib/palette';

export default function PlanScreen() {
  const currency = useCurrency();
  const colors = usePalette();
  const [offset, setOffset] = useState(0);
  const [pickingMonth, setPickingMonth] = useState(false);
  const { cycle, isCurrent, schedule } = useCycle(offset);
  const earned = isEarned(schedule.frequency);
  const words = payWords(schedule.frequency);
  const key = `${cycle.start}:${cycle.end}`;
  const today = toISODate(new Date());

  const { data: plan, stale: planStale } = useQuery(`plan:${schedule.frequency}:${cycle.start}`, (db) =>
    getPeriodPlan(db, cycle, schedule),
  );
  const { data: buckets, stale: bucketsStale } = useQuery(`buckets:${key}`, (db) => getBucketTotals(db, cycle));
  const { data: totals, stale: totalsStale } = useQuery(`totals:${key}`, (db) =>
    getTotals(db, { from: cycle.start, to: cycle.end }),
  );
  const { data: allTime } = useQuery('totals:all', (db) => getTotals(db));
  const { data: breakdown, stale: breakdownStale } = useQuery(`breakdown:expense:${key}`, (db) =>
    getCategoryBreakdown(db, 'expense', { from: cycle.start, to: cycle.end }),
  );
  const { data: recent } = useQuery('recent', (db) => listTransactions(db, { limit: 5 }));
  const { data: bills, stale: billsStale } = useQuery(`bills:${key}`, (db) => listBillOccurrences(db, cycle.start, cycle.end));
  // Just switched month: these numbers are still the old month's — dim them until the new ones load.
  const stale = planStale || bucketsStale || totalsStale || breakdownStale || billsStale;
  const unpaidBills = (bills ?? []).filter((b) => !b.paid).reduce((s, b) => s + b.bill.amount, 0);

  const spent = buckets ?? { needs: 0, wants: 0, savings: 0 };
  const planned = plan
    ? splitAmounts(plan.income, { needs: plan.needs_pct, wants: plan.wants_pct, savings: plan.savings_pct })
    : null;
  const left = daysLeft(cycle, today);
  const leftToSpend = planned ? planned.needs + planned.wants - spent.needs - spent.wants - unpaidBills : 0;
  const perDay = planned
    ? dailyAllowance({
        plan: planned,
        spentNeeds: spent.needs,
        spentWants: spent.wants,
        daysLeft: budgetDays(schedule, cycle, today),
        reserved: unpaidBills,
      })
    : 0;
  const topSpend = breakdown?.slice(0, 5) ?? [];
  const maxSpend = topSpend[0]?.total ?? 1;
  const spendTotal = (breakdown ?? []).reduce((t, c) => t + c.total, 0) || 1;

  const tabBarHeight = useFloatingBarHeight();

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-canvas dark:bg-neutral-950">
      <ScrollView contentContainerClassName="gap-4" contentContainerStyle={{ paddingBottom: tabBarHeight + 92 }}>
        <ScreenTitle title="Plan" right={<SettingsButton />} />

        {/* Cycle switcher */}
        <View
          className="mx-5 flex-row items-center justify-between rounded-2xl bg-white px-2 py-2 dark:bg-neutral-900"
          style={CARD_SHADOW}>
          <Pressable
            hitSlop={8}
            onPress={() => setOffset((o) => o - 1)}
            accessibilityLabel={`Previous ${words.period}`}
            className="h-9 w-9 items-center justify-center rounded-full active:bg-brand-soft">
            <Icon name="chevron_left" size={24} color={colors.brand} />
          </Pressable>
          <Pressable
            onPress={() => setPickingMonth(true)}
            accessibilityLabel={`Choose a ${words.period}`}
            className="flex-1 items-center rounded-xl py-0.5 active:bg-brand-soft">
            <View className="flex-row items-center gap-1">
              <Text className="text-base font-semibold text-ink dark:text-neutral-100">
                {formatCycle(cycle)}
                {isCurrent ? '' : ` ${cycle.start.slice(0, 4)}`}
              </Text>
              <Icon name="expand_more" size={18} color={colors.textMuted} />
            </View>
            <Text className="text-xs text-muted">
              {isCurrent ? `${left} ${left === 1 ? 'day' : 'days'} left` : `Past ${words.period}`}
            </Text>
          </Pressable>
          <Pressable
            hitSlop={8}
            disabled={isCurrent}
            onPress={() => setOffset((o) => o + 1)}
            accessibilityLabel={`Next ${words.period}`}
            className="h-9 w-9 items-center justify-center rounded-full active:bg-brand-soft">
            <Icon name="chevron_right" size={24} color={isCurrent ? colors.grid : colors.brand} />
          </Pressable>
        </View>

        <View className="gap-4" style={{ opacity: stale ? 0.35 : 1 }}>
          {/* Plan hero with plan vs actual */}
          {plan && planned ? (
            <Card
              onPress={() =>
                earned ? router.push('/payday') : router.push({ pathname: '/payday', params: { cycleStart: cycle.start } })
              }
              className="mx-5 gap-1 p-5">
              <View className="flex-row items-center justify-between">
                <View className="flex-row items-center gap-1.5">
                  <Text className="text-sm font-medium text-muted">
                    {earned ? `Left from what you earned this ${words.period}` : 'Left to spend this month'}
                  </Text>
                  <InfoButton
                    title="Needs, Wants & Savings"
                    text="Needs: rent, food, bills, travel. Wants: eating out, shopping, fun. Savings: money you put aside first."
                  />
                </View>
                <Icon name="edit" size={18} color={colors.textMuted} />
              </View>
              <Text
                className={`text-4xl font-bold tabular-nums ${leftToSpend < 0 ? 'text-expense' : 'text-ink dark:text-neutral-50'}`}
                selectable>
                {formatMoney(leftToSpend, currency)}
              </Text>
              {isCurrent && left > 0 && (
                <Text className="text-base font-semibold text-brand">
                  {schedule.frequency === 'daily'
                    ? `${formatMoney(perDay, currency)} to spend today`
                    : `${formatMoney(perDay, currency)} / day for ${left} ${left === 1 ? 'day' : 'days'}`}
                </Text>
              )}
              {earned && <Text className="text-sm text-muted">From {formatMoney(plan.income, currency)} earned so far</Text>}
              {unpaidBills > 0 && (
                <Text className="text-sm text-muted">after setting aside {formatMoney(unpaidBills, currency)} for bills</Text>
              )}

              <View className="mt-4 flex-row items-center gap-5 border-t border-neutral-100 pt-5 dark:border-neutral-800">
                <BucketDonut
                  segments={BUCKETS.map((b) => ({ key: b, color: BUCKET_COLOR[b], planned: planned[b], used: spent[b] }))}
                  center={`${planned.needs + planned.wants ? Math.round(((spent.needs + spent.wants) / (planned.needs + planned.wants)) * 100) : 0}%`}
                  caption="spent"
                  size={132}
                />
                <View className="flex-1 gap-3">
                  {BUCKETS.map((b) => {
                    const over = b !== 'savings' && spent[b] > planned[b];
                    return (
                      <View key={b} className="flex-row items-start gap-2">
                        <View className="mt-1.5 h-2.5 w-2.5 rounded-full" style={{ backgroundColor: BUCKET_COLOR[b] }} />
                        <View className="flex-1">
                          <Text className="text-sm font-semibold text-ink dark:text-neutral-200">{BUCKET_LABEL[b]}</Text>
                          <Text className={`text-xs tabular-nums ${over ? 'font-semibold text-expense' : 'text-muted'}`}>
                            {formatCompact(spent[b], currency)} of {formatCompact(planned[b], currency)}
                            {over ? ' · over' : ''}
                          </Text>
                        </View>
                      </View>
                    );
                  })}
                </View>
              </View>
              <Text className="mt-3 text-xs text-muted">
                Savings rate {savingsRate(plan.income, spent.savings)}% · Total saved{' '}
                {formatMoney(allTime?.saving ?? 0, currency)}
              </Text>
            </Card>
          ) : plan === null && isCurrent ? (
            <Card onPress={() => router.push('/payday')} className="mx-5 gap-2 p-5">
              <View className="h-12 w-12 items-center justify-center rounded-2xl bg-brand-soft">
                <Icon name="payments" size={26} color={colors.brand} />
              </View>
              <Text className="text-xl font-bold text-ink dark:text-neutral-50">
                {earned ? `No ${words.pay} logged this ${words.period} yet` : 'Salary arrived?'}
              </Text>
              <Text className="text-base text-muted">
                {earned
                  ? 'Log what you earn and Vault splits it into Needs, Wants and Savings — savings first.'
                  : 'Split it into Needs, Wants and Savings before you spend anything. Takes a minute.'}
              </Text>
              <Text className="mt-1 text-base font-semibold text-brand">{words.planCta} →</Text>
            </Card>
          ) : plan === null ? (
            <Card className="mx-5 p-5">
              <Text className="text-base text-muted">
                {earned ? `No ${words.pay} logged this ${words.period}.` : 'No salary plan for this month.'}
              </Text>
            </Card>
          ) : null}

          {/* Cycle totals */}
          <View className="flex-row gap-3 px-5">
            {(['income', 'expense', 'saving'] as const).map((type) => (
              <View key={type} className="flex-1">
                <Card onPress={() => router.push({ pathname: '/activity', params: { type } })} className="gap-1 p-3.5">
                  <Icon
                    name={type === 'income' ? 'arrow_downward' : type === 'expense' ? 'arrow_upward' : 'savings'}
                    size={18}
                    color={TYPE_COLOR[type]}
                  />
                  <Text className="text-xs font-medium text-muted">
                    {type === 'income' ? 'Income' : type === 'expense' ? 'Spent' : 'Saved'}
                  </Text>
                  <Text className="text-lg font-bold tabular-nums text-ink dark:text-neutral-50" numberOfLines={1}>
                    {formatCompact(totals?.[type] ?? 0, currency)}
                  </Text>
                </Card>
              </View>
            ))}
          </View>

          {/* Bills this cycle */}
          <View>
            <SectionTitle
              title={`Bills this ${words.period}`}
              info="Regular payments like rent, EMIs and recharges. Vault keeps money aside for them so your daily budget is real."
              right={
                <Pressable hitSlop={8} onPress={() => router.push('/bills')}>
                  <Text className="text-sm font-semibold text-brand">{bills?.length ? 'Manage' : 'Add bills'}</Text>
                </Pressable>
              }
            />
            <Card className="mx-5 overflow-hidden">
              {bills && bills.length === 0 ? (
                <Pressable
                  onPress={() => router.push('/bill')}
                  className="flex-row items-center gap-3 px-4 py-3.5 active:opacity-70">
                  <Icon name="receipt_long" size={20} color={colors.brand} />
                  <Text className="flex-1 text-sm font-semibold text-brand">Add your first bill</Text>
                  <Icon name="chevron_right" size={18} color={colors.brand} />
                </Pressable>
              ) : (
                bills?.map((occ) => <BillRow key={`${occ.bill.id}:${occ.dueDate}`} occ={occ} currency={currency} />)
              )}
            </Card>
          </View>

          {/* Weekly review */}
          {isCurrent && (
            <Card onPress={() => router.push('/week')} className="mx-5 flex-row items-center gap-3 p-4">
              <View className="h-11 w-11 items-center justify-center rounded-2xl bg-brand-soft">
                <Icon name="bar_chart" size={22} color={colors.brand} />
              </View>
              <View className="flex-1">
                <Text className="text-base font-semibold text-ink dark:text-neutral-50">Weekly review</Text>
                <Text className="text-sm text-muted">Income, spending and check-ins this week</Text>
              </View>
              <Icon name="chevron_right" size={22} color={colors.textMuted} />
            </Card>
          )}

          {/* Top spending */}
          {topSpend.length > 0 && (
            <View>
              <SectionTitle title="Spending by category" info="Where your money went this period, biggest first." />
              <Card className="mx-5 gap-4 p-4">
                {topSpend.map((c) => {
                  const cs = categoryStyle(c.name, 'expense');
                  return (
                    <View key={c.category_id} className="flex-row items-center gap-3">
                      <View
                        className="h-10 w-10 items-center justify-center rounded-xl"
                        style={{ backgroundColor: `${cs.color}1a` }}>
                        <Icon name={cs.icon} size={20} color={cs.color} />
                      </View>
                      <View className="flex-1 gap-1.5">
                        <View className="flex-row justify-between">
                          <Text className="text-sm font-semibold text-ink dark:text-neutral-200">{c.name}</Text>
                          <Text className="text-sm tabular-nums text-muted">
                            {formatMoney(c.total, currency)} · {Math.round((c.total / spendTotal) * 100)}%
                          </Text>
                        </View>
                        <View className="h-1.5 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                          <View
                            className="h-1.5 rounded-full"
                            style={{ width: `${Math.max(4, (c.total / maxSpend) * 100)}%`, backgroundColor: colors.brand }}
                          />
                        </View>
                      </View>
                    </View>
                  );
                })}
              </Card>
            </View>
          )}

          {/* Recent */}
          <View>
            <SectionTitle
              title="Recent"
              right={
                <Pressable hitSlop={8} onPress={() => router.push('/activity')}>
                  <Text className="text-sm font-semibold text-brand">See all</Text>
                </Pressable>
              }
            />
            <Card className="mx-5 overflow-hidden">
              {recent && recent.length === 0 && (
                <Text className="p-5 text-center text-muted">No transactions yet. Start by logging what you earn.</Text>
              )}
              {recent?.map((tx) => (
                <TransactionRow key={tx.id} tx={tx} currency={currency} />
              ))}
            </Card>
          </View>
        </View>
      </ScrollView>
      <PeriodSheet
        visible={pickingMonth}
        schedule={schedule}
        selected={-offset}
        currency={currency}
        title={`Choose a ${words.period}`}
        onSelect={(back) => setOffset(-back)}
        onClose={() => setPickingMonth(false)}
      />
      <AddFab />
    </SafeAreaView>
  );
}
