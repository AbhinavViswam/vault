import { type Href, router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Pressable, Text, View } from 'react-native';

import { hideChecklist, loadChecklist } from '@/db/checklist-repo';
import { notifyDataChanged, useQuery } from '@/db/store';
import { checklistSteps, showChecklist, type ChecklistStepId } from '@/domain/checklist';
import { usePalette } from '@/lib/palette';

import { Card } from './card';
import { Icon } from './icon';

const TARGET: Record<ChecklistStepId, Href> = {
  paySetUp: '/payday',
  loggedSpend: '/quick-log',
  hasBills: '/bill',
  hasAccountOrGoal: '/pot-edit',
  remindersOn: '/settings',
  backedUp: '/settings',
};

/** "Getting started" card on Today: one step at a time, each with a short reason. */
export function GettingStarted() {
  const db = useSQLiteContext();
  const colors = usePalette();
  const { data } = useQuery('checklist', loadChecklist);
  if (!data || !showChecklist(data.state, data.hidden)) return null;

  const steps = checklistSteps(data.state);
  const done = steps.filter((s) => s.done).length;

  async function hide() {
    await hideChecklist(db);
    notifyDataChanged();
  }

  return (
    <Card className="mx-5 gap-1 p-4">
      <View className="flex-row items-center justify-between pb-1">
        <View>
          <Text className="text-base font-bold text-ink dark:text-neutral-50">Getting started</Text>
          <Text className="text-xs text-muted">
            {done} of {steps.length} done
          </Text>
        </View>
        <Pressable onPress={hide} hitSlop={10} accessibilityLabel="Hide getting started" className="active:opacity-60">
          <Icon name="close" size={20} color={colors.textMuted} />
        </Pressable>
      </View>
      <View className="mb-2 h-1.5 overflow-hidden rounded-full bg-brand-soft dark:bg-neutral-800">
        <View className="h-1.5 rounded-full bg-brand" style={{ width: `${(done / steps.length) * 100}%` }} />
      </View>
      {steps.map((s) => (
        <Pressable
          key={s.id}
          disabled={s.done}
          onPress={() => router.push(TARGET[s.id])}
          className="flex-row items-center gap-3 rounded-xl py-2 active:opacity-60">
          <Icon
            name={s.done ? 'check_circle' : 'radio_button_unchecked'}
            size={22}
            color={s.done ? colors.brand : colors.textMuted}
          />
          <View className="flex-1">
            <Text
              className={`text-sm font-semibold ${s.done ? 'text-muted line-through' : 'text-ink dark:text-neutral-100'}`}>
              {s.title}
            </Text>
            {!s.done && <Text className="text-xs text-muted">{s.why}</Text>}
          </View>
          {!s.done && <Icon name="chevron_right" size={18} color={colors.textMuted} />}
        </Pressable>
      ))}
    </Card>
  );
}
