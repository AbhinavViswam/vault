import '@/global.css';

import { DarkTheme, DefaultTheme, Stack, ThemeProvider, type ErrorBoundaryProps } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';
import * as SystemUI from 'expo-system-ui';
import { useCallback, useEffect, useState } from 'react';
import { Text, useColorScheme, View } from 'react-native';

import { AlertHost } from '@/components/alert';
import { BrandSplash } from '@/components/brand-splash';
import { AppButton } from '@/components/button';
import { CelebrationHost } from '@/components/celebration';
import { DbRescue } from '@/components/db-rescue';
import { AppLockGate } from '@/components/lock-screen';
import { migrateDbIfNeeded } from '@/db/schema';
import { usePalette } from '@/lib/palette';
import { SyncManager } from '@/sync/sync-manager';

/** Any unexpected error while drawing a screen: a friendly message instead of the app closing. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <View className="flex-1 justify-center gap-4 bg-canvas p-6 dark:bg-neutral-950">
      <Text className="text-2xl font-bold text-ink dark:text-neutral-50">Something went wrong</Text>
      <Text className="text-base leading-6 text-muted">Your data is safe. Tap Try again to reload this screen.</Text>
      <AppButton label="Try again" onPress={retry} />
      <Text className="text-xs text-muted" selectable>
        Details: {error.message}
      </Text>
    </View>
  );
}

export default function RootLayout() {
  const colors = usePalette();
  // Database couldn't be opened/updated → rescue screen; "Try again" remounts the provider.
  const [dbError, setDbError] = useState<Error | null>(null);
  const [dbAttempt, setDbAttempt] = useState(0);
  // Called by SQLiteProvider while it renders — defer the state update.
  const onDbError = useCallback((e: Error) => setTimeout(() => setDbError(e), 0), []);
  const dark = useColorScheme() === 'dark';
  const base = dark ? DarkTheme : DefaultTheme;
  const theme = {
    ...base,
    colors: {
      ...base.colors,
      primary: colors.brand,
      background: colors.background,
      card: colors.surface,
      text: colors.text,
      border: colors.grid,
    },
  };
  // Window background shows behind the system navigation bar and during transitions.
  useEffect(() => {
    SystemUI.setBackgroundColorAsync(colors.background).catch(() => {});
  }, [colors.background]);
  return (
    <ThemeProvider value={theme}>
      {dbError ? (
        <DbRescue
          error={dbError}
          onRetry={() => {
            setDbError(null);
            setDbAttempt((n) => n + 1);
          }}
        />
      ) : (
        <SQLiteProvider key={dbAttempt} databaseName="vault.db" onInit={migrateDbIfNeeded} onError={onDbError}>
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
            <Stack.Screen name="transaction" options={{ presentation: 'modal', title: 'Transaction' }} />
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
            <Stack.Screen name="investment-close" options={{ presentation: 'modal', title: 'Close investment' }} />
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
      )}
    </ThemeProvider>
  );
}
