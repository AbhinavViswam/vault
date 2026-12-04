import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getFirstLogDate } from '@/db/checklist-repo';
import { getPeriodTotals } from '@/db/plan-repo';
import { useQuery } from '@/db/store';
import { formatCycle } from '@/domain/budget';
import { periodsSince, type PaySchedule } from '@/domain/pay';
import { formatCompact } from '@/lib/money';
import { usePalette } from '@/lib/palette';

import { Icon } from './icon';

/**
 * Plan tab's month list: every pay month (or week) since the first entry, grouped by year,
 * each with what was spent and saved. Picking one returns its offset (0 = current, 1 = one back…).
 */
export function PeriodSheet({
  visible,
  schedule,
  selected,
  currency,
  title,
  onSelect,
  onClose,
}: {
  visible: boolean;
  schedule: PaySchedule;
  /** How many periods back is currently shown (0 = current). */
  selected: number;
  currency: string;
  title: string;
  onSelect: (periodsBack: number) => void;
  onClose: () => void;
}) {
  const colors = usePalette();
  const { data } = useQuery(`periodList:${schedule.frequency}:${schedule.paydayDay}:${schedule.weekday}`, async (db) => {
    const periods = periodsSince(await getFirstLogDate(db), new Date(), schedule);
    return getPeriodTotals(db, periods);
  });

  // Group by the year the period starts in.
  const years: { year: string; rows: { back: number; label: string; spent: number; saved: number }[] }[] = [];
  (data ?? []).forEach((r, back) => {
    const year = r.period.start.slice(0, 4);
    let group = years[years.length - 1];
    if (!group || group.year !== year) {
      group = { year, rows: [] };
      years.push(group);
    }
    group.rows.push({ back, label: formatCycle(r.period), spent: r.spent, saved: r.saved });
  });

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable className="flex-1 bg-black/40" onPress={onClose} accessibilityLabel="Close" />
      <View className="max-h-[75%] rounded-t-[28px] bg-white dark:bg-neutral-900">
        <SafeAreaView edges={['bottom']}>
          <View className="items-center pt-3">
            <View className="h-1.5 w-10 rounded-full bg-neutral-300 dark:bg-neutral-700" />
          </View>
          <Text className="px-6 pb-2 pt-4 text-lg font-bold text-ink dark:text-neutral-50">{title}</Text>
          <ScrollView contentContainerClassName="pb-4">
            {years.map((g) => (
              <View key={g.year}>
                <Text className="px-6 pb-1 pt-3 text-sm font-semibold uppercase tracking-wide text-muted">{g.year}</Text>
                {g.rows.map((r) => {
                  const on = r.back === selected;
                  return (
                    <Pressable
                      key={r.back}
                      onPress={() => {
                        onSelect(r.back);
                        onClose();
                      }}
                      className={`mx-3 flex-row items-center gap-3 rounded-2xl px-4 py-3 ${on ? 'bg-brand-soft dark:bg-brand/25' : 'active:bg-neutral-50 dark:active:bg-neutral-800'}`}>
                      <View className="flex-1">
                        <Text className={`text-base ${on ? 'font-semibold text-brand' : 'text-ink dark:text-neutral-100'}`}>
                          {r.label}
                          {r.back === 0 ? '  ·  now' : ''}
                        </Text>
                        <Text className="text-xs text-muted">
                          Spent {formatCompact(r.spent, currency)} · Saved {formatCompact(r.saved, currency)}
                        </Text>
                      </View>
                      {on && <Icon name="check" size={20} color={colors.brand} />}
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}
