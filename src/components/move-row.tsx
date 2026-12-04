import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import type { MoneyMove } from '@/db/activity-repo';
import { formatMoney } from '@/lib/money';
import { usePalette } from '@/lib/palette';

import { Icon } from './icon';

/** An account or investment entry in Activity (not a transaction). Tap → the account / investment. */
export function MoveRow({ move, currency }: { move: MoneyMove; currency: string }) {
  const colors = usePalette();
  return (
    <Pressable
      onPress={() => router.push(move.href)}
      className="flex-row items-center gap-3 px-4 py-3 active:bg-neutral-50 dark:active:bg-neutral-800">
      <View className="h-11 w-11 items-center justify-center rounded-2xl bg-brand-soft dark:bg-brand/20">
        <Icon name={move.icon} size={22} color={colors.brand} />
      </View>
      <View className="flex-1">
        <Text className="text-base font-semibold text-ink dark:text-neutral-50" numberOfLines={1}>
          {move.title}
        </Text>
        <Text className="text-sm text-muted" numberOfLines={1}>
          {move.detail}
        </Text>
      </View>
      <Text className="text-base font-bold tabular-nums text-muted" selectable>
        {move.sign}
        {formatMoney(move.amount, currency)}
      </Text>
    </Pressable>
  );
}
