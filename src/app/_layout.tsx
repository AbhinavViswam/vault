import '@/global.css';

import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';
import * as SystemUI from 'expo-system-ui';
import { useEffect } from 'react';
import { useColorScheme } from 'react-native';

import { AlertHost } from '@/components/alert';
import { BrandSplash } from '@/components/brand-splash';
import { CelebrationHost } from '@/components/celebration';
import { AppLockGate } from '@/components/lock-screen';
import { migrateDbIfNeeded } from '@/db/schema';
import { usePalette } from '@/lib/palette';
import { SyncManager } from '@/sync/sync-manager';

export default function RootLayout() {
  const colors = usePalette();
  const dark = useColorScheme() === 'dark';
  const base = dark ? DarkTheme : DefaultTheme;
  const theme = {
    ...base,
    colors: { ...base.colors, primary: colors.brand, background: colors.background, card: colors.surface, text: colors.text, border: colors.grid },
  };
  // Window background shows behind the system navigation bar and during transitions.
  useEffect(() => {
    SystemUI.setBackgroundColorAsync(colors.background).catch(() => {});
  }, [colors.background]);
  return (
    <ThemeProvider value={theme}>
      <SQLiteProvider databaseName="vault.db" onInit={migrateDbIfNeeded}>
        <SyncManager />
        <Stack
          screenOptions={{
            headerShadowVisible: false,
            headerStyle: { backgroundColor: colors.background },
            headerTintColor: colors.text,
            headerTitleStyle: { fontWeight: '700' },
            contentStyle: { backgroundColor: colors.background },
          }}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen
            name="transaction"
            options={{ presentation: 'modal', title: 'Transaction' }}
          />
          <Stack.Screen name="payday" options={{ presentation: 'modal', title: 'Payday' }} />
          <Stack.Screen name="categories" options={{ title: 'Spending categories' }} />
          <Stack.Screen
            name="quick-log"
            options={{
              presentation: 'formSheet',
              headerShown: false,
              sheetAllowedDetents: [0.85],
              sheetGrabberVisible: true,
              sheetCornerRadius: 28,
            }}
          />
          <Stack.Screen name="daily-budget" options={{ presentation: 'modal', title: 'Daily budget' }} />
          <Stack.Screen name="streak" options={{ title: 'Logging streak' }} />
          <Stack.Screen name="bills" options={{ title: 'Bills' }} />
          <Stack.Screen name="bill" options={{ presentation: 'modal', title: 'Bill' }} />
          <Stack.Screen name="goal" options={{ presentation: 'modal', title: 'Goal' }} />
          <Stack.Screen name="goal-add" options={{ presentation: 'modal', title: 'Add savings' }} />
          <Stack.Screen name="investment" options={{ title: 'Investment' }} />
          <Stack.Screen name="investment-edit" options={{ presentation: 'modal', title: 'Investment' }} />
          <Stack.Screen name="investment-add" options={{ presentation: 'modal', title: 'Add money' }} />
          <Stack.Screen name="week" options={{ title: 'Weekly review' }} />
          <Stack.Screen name="app-lock" options={{ presentation: 'modal', title: 'App lock' }} />
          <Stack.Screen name="pot" options={{ title: 'Savings account' }} />
          <Stack.Screen name="pot-edit" options={{ presentation: 'modal', title: 'Savings account' }} />
          <Stack.Screen name="pot-move" options={{ presentation: 'modal', title: 'Savings account' }} />
          <Stack.Screen name="balance" options={{ presentation: 'modal', title: 'Spending money' }} />
          <Stack.Screen name="settings" options={{ title: 'Settings' }} />
          <Stack.Screen name="coach" options={{ title: 'Ask Vault' }} />
          <Stack.Screen name="onboarding" options={{ headerShown: false, gestureEnabled: false }} />
        </Stack>
        <CelebrationHost />
        <AppLockGate />
        <AlertHost />
        <BrandSplash />
      </SQLiteProvider>
    </ThemeProvider>
  );
}
