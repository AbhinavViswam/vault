import { router, type Href } from 'expo-router';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { InvestmentView } from '@/db/investments-repo';
import type { PotView } from '@/db/pots-repo';
import { KIND_INFO } from '@/domain/investments';
import { formatMoney } from '@/lib/money';
import { TYPE_COLOR, usePalette } from '@/lib/palette';

import { Icon, type IconName } from './icon';

type Worth = { inHand: number; savings: number; investments: number; total: number };

/**
 * Savings tab → tap Spending money / Savings / Invested: every amount exact (₹3,000, never "3K"),
 * with what makes it up — each account and each investment. Rows open their screens.
 */
export function MoneySheet({
  visible,
  onClose,
  worth,
  pots,
  investments,
  currency,
}: {
  visible: boolean;
  onClose: () => void;
  worth: Worth;
  pots: PotView[];
  investments: InvestmentView[];
  currency: string;
}) {
  const colors = usePalette();
  const fmt = (m: number) => `${m < 0 ? '−' : ''}${formatMoney(Math.abs(m), currency)}`;
  const go = (href: Href) => {
    onClose();
    router.push(href);
  };
  // Savings that aren't in any account: whatever the accounts don't explain, so the rows add up.
  const inAccounts = pots.reduce((s, p) => s + p.summary.balance, 0);
  const loose = worth.savings - inAccounts;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable className="flex-1 bg-black/40" onPress={onClose} accessibilityLabel="Close" />
      <View className="max-h-[80%] rounded-t-[28px] bg-white dark:bg-neutral-900">
        <SafeAreaView edges={['bottom']}>
          <View className="items-center pt-3">
            <View className="h-1.5 w-10 rounded-full bg-neutral-300 dark:bg-neutral-700" />
          </View>
          <View className="flex-row items-baseline justify-between px-6 pb-2 pt-4">
            <Text className="text-lg font-bold text-ink dark:text-neutral-50">Where your money is</Text>
            <Text className="text-lg font-bold tabular-nums text-ink dark:text-neutral-50">{fmt(worth.total)}</Text>
          </View>
          <ScrollView contentContainerClassName="pb-6">
            <Group icon="account_balance_wallet" color={TYPE_COLOR.income} label="Spending money" total={fmt(worth.inHand)}>
              <Row label="Fix my balance" hint="Match it to your bank + wallet" onPress={() => go('/balance')} />
            </Group>

            <Group icon="savings" color={TYPE_COLOR.saving} label="Savings" total={fmt(worth.savings)}>
              {pots.map((p) => (
                <Row
                  key={p.id}
                  label={`${p.emoji} ${p.name}`}
                  value={fmt(p.summary.balance)}
                  onPress={() => go({ pathname: '/pot', params: { id: String(p.id) } })}
                />
              ))}
              {loose !== 0 && <Row label="Not in an account" value={fmt(loose)} />}
              {pots.length === 0 && loose === 0 && <Row label="Nothing saved yet" />}
            </Group>

            <Group icon="trending_up" color={colors.brand} label="Invested" total={fmt(worth.investments)}>
              {investments.map((i) => {
                const gain = i.summary.value - i.summary.invested;
                return (
                  <Row
                    key={i.id}
                    label={`${KIND_INFO[i.kind].emoji} ${i.name}`}
                    value={fmt(i.summary.value)}
                    hint={gain !== 0 ? `${gain > 0 ? '+' : '−'}${formatMoney(Math.abs(gain), currency)}` : undefined}
                    hintColor={gain > 0 ? 'text-income' : 'text-expense'}
                    onPress={() => go({ pathname: '/investment', params: { id: String(i.id) } })}
                  />
                );
              })}
              {investments.length === 0 && <Row label="No investments yet" />}
            </Group>
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

function Group({
  icon,
  color,
  label,
  total,
  children,
}: {
  icon: IconName;
  color: string;
  label: string;
  total: string;
  children: React.ReactNode;
}) {
  return (
    <View className="mx-3 mt-2 rounded-2xl px-3 py-2">
      <View className="flex-row items-center gap-3 py-1.5">
        <View className="h-8 w-8 items-center justify-center rounded-xl" style={{ backgroundColor: `${color}1f` }}>
          <Icon name={icon} size={18} color={color} />
        </View>
        <Text className="flex-1 text-base font-semibold text-ink dark:text-neutral-100">{label}</Text>
        <Text className="text-base font-bold tabular-nums text-ink dark:text-neutral-100" selectable>
          {total}
        </Text>
      </View>
      <View className="ml-11">{children}</View>
    </View>
  );
}

function Row({
  label,
  value,
  hint,
  hintColor = 'text-muted',
  onPress,
}: {
  label: string;
  value?: string;
  hint?: string;
  hintColor?: string;
  onPress?: () => void;
}) {
  const colors = usePalette();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      className="flex-row items-center gap-2 rounded-xl py-2 active:opacity-60">
      <View className="flex-1">
        <Text className={`text-sm ${onPress && !value ? 'font-semibold text-brand' : 'text-ink dark:text-neutral-200'}`}>
          {label}
        </Text>
        {hint && <Text className={`text-xs ${hintColor}`}>{hint}</Text>}
      </View>
      {value && (
        <Text className="text-sm font-semibold tabular-nums text-ink dark:text-neutral-200" selectable>
          {value}
        </Text>
      )}
      {onPress && <Icon name="chevron_right" size={18} color={colors.textMuted} />}
    </Pressable>
  );
}
