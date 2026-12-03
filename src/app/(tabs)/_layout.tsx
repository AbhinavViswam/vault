import { Redirect } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';

import { FloatingTabBar } from '@/components/floating-tab-bar';
import { getSetting } from '@/db/repo';
import { useQuery } from '@/db/store';

export default function TabsLayout() {
  const { data: onboarded } = useQuery('setting:onboarded', (db) => getSetting(db, 'onboarded'));

  if (onboarded === undefined) return null; // still reading the setting
  if (onboarded === null) return <Redirect href="/onboarding" />;

  return (
    <Tabs tabBar={(props) => <FloatingTabBar {...props} />} screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="index" options={{ title: 'Today' }} />
      <Tabs.Screen name="plan" options={{ title: 'Plan' }} />
      <Tabs.Screen name="goals" options={{ title: 'Savings' }} />
      <Tabs.Screen name="coach" options={{ title: 'Coach' }} />
      <Tabs.Screen name="activity" options={{ title: 'Activity' }} />
    </Tabs>
  );
}
