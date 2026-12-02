import { router } from 'expo-router';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { listBills } from '@/db/bills-repo';
import { useQuery } from '@/db/store';
import { useCurrency } from '@/hooks/use-currency';
import { ordinal } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { AppButton } from '@/components/button';

export default function BillsScreen() {
  const currency = useCurrency();
  const { data: bills } = useQuery('bills', listBills);
  const total = (bills ?? []).reduce((s, b) => s + b.amount, 0);

  return (
    <ScrollView className="flex-1 bg-canvas dark:bg-neutral-950" contentContainerClassName="gap-4 p-5 pb-16">
      <Text className="text-base text-muted">
        Fixed monthly payments like rent, EMIs and recharges. Vault sets them aside before working out
        your daily budget, and reminds you before they’re due.
      </Text>

      {bills && bills.length > 0 && (
        <View className="overflow-hidden rounded-2xl bg-white card-shadow dark:bg-neutral-900">
          {bills.map((b, i) => (
            <Pressable
              key={b.id}
              onPress={() => router.push({ pathname: '/bill', params: { id: String(b.id) } })}
              className={`flex-row items-center gap-3 px-4 py-3 active:opacity-60 ${
                i > 0 ? 'border-t border-neutral-100 dark:border-neutral-800' : ''
              }`}>
              <View className="flex-1">
                <Text className="text-base font-medium text-ink dark:text-neutral-50">{b.name}</Text>
                <Text className="text-sm text-muted">
                  Every month on the {ordinal(b.due_day)} · {b.category_name}
                </Text>
              </View>
              <Text className="text-base font-semibold tabular-nums text-neutral-800 dark:text-neutral-200">
                {formatMoney(b.amount, currency)}
              </Text>
            </Pressable>
          ))}
          <View className="flex-row justify-between border-t border-neutral-100 px-4 py-3 dark:border-neutral-800">
            <Text className="text-sm font-semibold text-muted">Total per month</Text>
            <Text className="text-sm font-bold tabular-nums text-neutral-800 dark:text-neutral-200">
              {formatMoney(total, currency)}
            </Text>
          </View>
        </View>
      )}

      {bills && bills.length === 0 && (
        <Text className="py-6 text-center text-muted">No bills yet.</Text>
      )}

      <AppButton label="Add a bill" onPress={() => router.push('/bill')} />
    </ScrollView>
  );
}
