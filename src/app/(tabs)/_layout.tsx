import { Redirect } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';

import { getSetting } from '@/db/repo';
import { useQuery } from '@/db/store';
import { usePalette } from '@/lib/palette';

export default function TabsLayout() {
  const colors = usePalette();
  const { data: onboarded } = useQuery('setting:onboarded', (db) => getSetting(db, 'onboarded'));

  if (onboarded === undefined) return null; // still reading the setting
  if (onboarded === null) return <Redirect href="/onboarding" />;

  return (
    <NativeTabs
      tintColor={colors.brand}
      indicatorColor={colors.brandSoft}
      backgroundColor={colors.surface}
      labelVisibilityMode="labeled">
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Today</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon md="today" />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="plan">
        <NativeTabs.Trigger.Label>Plan</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon md="pie_chart" />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="goals">
        <NativeTabs.Trigger.Label>Savings</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon md="savings" />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="coach">
        <NativeTabs.Trigger.Label>Coach</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon md="forum" />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="activity">
        <NativeTabs.Trigger.Label>Activity</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon md="receipt_long" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
