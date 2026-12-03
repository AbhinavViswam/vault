import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, Text, useColorScheme, View } from 'react-native';

import { usePalette } from '@/lib/palette';

import { CARD_SHADOW } from './card';
import { Icon } from './icon';
import { InfoButton } from './info-button';

export function ScreenTitle({ title, subtitle, right }: { title: string; subtitle?: string; right?: ReactNode }) {
  return (
    <View className="flex-row items-center justify-between px-5 pb-1 pt-4">
      <View className="flex-1">
        {subtitle && <Text className="text-sm font-medium text-muted">{subtitle}</Text>}
        <Text className="text-3xl font-bold text-ink dark:text-neutral-50">{title}</Text>
      </View>
      {right}
    </View>
  );
}

/** Section heading; pass `info` for a ⓘ that explains the section in a short popup. */
export function SectionTitle({ title, right, info }: { title: string; right?: ReactNode; info?: string }) {
  return (
    <View className="flex-row items-center justify-between px-5 pb-2 pt-2">
      <View className="flex-row items-center gap-1.5">
        <Text className="text-base font-bold text-ink dark:text-neutral-100">{title}</Text>
        {info && <InfoButton title={title} text={info} />}
      </View>
      {right}
    </View>
  );
}

export function SettingsButton() {
  const colors = usePalette();
  const dark = useColorScheme() === 'dark';
  return (
    <Pressable
      onPress={() => router.push('/settings')}
      hitSlop={8}
      accessibilityLabel="Settings"
      className="h-10 w-10 items-center justify-center rounded-full bg-white active:opacity-70 dark:bg-neutral-800"
      style={dark ? undefined : CARD_SHADOW}>
      <Icon name="settings" size={22} color={colors.text} />
    </Pressable>
  );
}
