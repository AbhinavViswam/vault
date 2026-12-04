import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import type { TransactionWithCategory } from '@/db/types';
import { categoryStyle } from '@/lib/category-style';
import { formatDay } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { TYPE_CLASSES, TYPE_SIGN } from '@/lib/palette';

import { Icon } from './icon';

type Props = {
  tx: TransactionWithCategory;
  currency: string;
  showDate?: boolean;
};

export function TransactionRow({ tx, currency, showDate = true }: Props) {
  const cls = TYPE_CLASSES[tx.type];
  const style = categoryStyle(tx.category_name, tx.type);
  // Don't repeat the category as the note ("Salary · Salary").
  const note = tx.note.toLowerCase() === tx.category_name.toLowerCase() ? '' : tx.note;
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/transaction', params: { id: String(tx.id) } })}
      className="flex-row items-center gap-3 px-4 py-3 active:bg-neutral-50 dark:active:bg-neutral-800">
      <View className="h-11 w-11 items-center justify-center rounded-2xl" style={{ backgroundColor: `${style.color}1a` }}>
        <Icon name={style.icon} size={22} color={style.color} />
      </View>
      <View className="flex-1">
        <Text className="text-base font-semibold text-ink dark:text-neutral-50" numberOfLines={1}>
          {note || tx.category_name}
        </Text>
        {(note || showDate || (tx.type === 'expense' && tx.pot_name)) && (
          <Text className="text-sm text-muted" numberOfLines={1}>
            {[note ? tx.category_name : null, tx.type === 'expense' && tx.pot_name ? `from ${tx.pot_name}` : null, showDate ? formatDay(tx.date) : null]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        )}
      </View>
      <Text className={`text-base font-bold tabular-nums ${tx.type === 'expense' ? 'text-ink dark:text-neutral-50' : cls.text}`} selectable>
        {TYPE_SIGN[tx.type]}
        {formatMoney(tx.amount, currency)}
      </Text>
    </Pressable>
  );
}
