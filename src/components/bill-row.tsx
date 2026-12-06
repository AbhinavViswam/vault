import { useSQLiteContext } from 'expo-sqlite';
import { useRef } from 'react';
import { Pressable, Text, View } from 'react-native';

import { markBillPaid, unmarkBillPaid, type BillOccurrence } from '@/db/bills-repo';
import { notifyDataChanged } from '@/db/store';
import { billStatus, dueLabel } from '@/domain/planning';
import { fromISODate, toISODate } from '@/lib/dates';
import { formatMoney } from '@/lib/money';

import { showAlert } from './alert';
import { Icon } from './icon';

const STATUS: Record<string, { text: string; pill: string }> = {
  overdue: { text: 'text-expense', pill: 'bg-expense/10' },
  'due-today': { text: 'text-needs', pill: 'bg-needs/10' },
  'due-soon': { text: 'text-needs', pill: 'bg-needs/10' },
  upcoming: { text: 'text-muted', pill: 'bg-neutral-100 dark:bg-neutral-800' },
  paid: { text: 'text-income', pill: 'bg-income/10' },
};

/** One bill occurrence with a tap-to-toggle "paid" check. */
export function BillRow({ occ, currency }: { occ: BillOccurrence; currency: string }) {
  const db = useSQLiteContext();
  const today = toISODate(new Date());
  const status = billStatus(occ.dueDate, occ.paid, today);
  const busy = useRef(false); // ignore taps while a mark-paid is still saving

  async function toggle() {
    if (busy.current) return;
    if (occ.paid) {
      showAlert('Mark as unpaid?', `This also deletes the ${occ.bill.name} expense it recorded.`, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Mark unpaid',
          style: 'destructive',
          onPress: async () => {
            await unmarkBillPaid(db, occ.bill.id, occ.dueDate);
            notifyDataChanged();
          },
        },
      ]);
      return;
    }
    busy.current = true;
    try {
      await markBillPaid(db, occ.bill, occ.dueDate, today);
      notifyDataChanged();
    } finally {
      busy.current = false;
    }
  }

  const dueText = occ.paid
    ? `Paid · ${fromISODate(occ.dueDate).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`
    : dueLabel(occ.dueDate, today);

  return (
    <View className="flex-row items-center gap-3 px-4 py-3">
      <Pressable
        onPress={toggle}
        hitSlop={10}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: occ.paid }}
        accessibilityLabel={`${occ.bill.name} paid`}
        className={`h-8 w-8 items-center justify-center rounded-full border-2 ${
          occ.paid ? 'border-income bg-income' : 'border-neutral-300 dark:border-neutral-600'
        }`}>
        {occ.paid && <Icon name="check" size={18} color="#ffffff" />}
      </Pressable>
      <View className="flex-1 gap-1">
        <Text
          className={`text-base font-semibold ${occ.paid ? 'text-muted line-through' : 'text-ink dark:text-neutral-50'}`}
          numberOfLines={1}>
          {occ.bill.name}
        </Text>
        <View className={`self-start rounded-full px-2 py-0.5 ${STATUS[status].pill}`}>
          <Text className={`text-xs font-semibold ${STATUS[status].text}`}>{dueText}</Text>
        </View>
      </View>
      <Text className="text-base font-bold tabular-nums text-ink dark:text-neutral-100">
        {formatMoney(occ.bill.amount, currency)}
      </Text>
    </View>
  );
}
