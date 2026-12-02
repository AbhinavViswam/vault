import type { ReactNode } from 'react';
import { Pressable, useColorScheme, View, type ViewStyle } from 'react-native';

/** Soft shadow for white cards on the light canvas. */
export const CARD_SHADOW: ViewStyle = {
  boxShadow: '0px 1px 2px rgba(24, 24, 27, 0.04), 0px 4px 16px rgba(24, 24, 27, 0.05)',
};

/** The standard white surface. Pass `onPress` to make it tappable. */
export function Card({
  children,
  className = '',
  onPress,
  accessibilityLabel,
}: {
  children: ReactNode;
  className?: string;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  const dark = useColorScheme() === 'dark';
  const base = `rounded-3xl bg-white dark:border dark:border-white/[0.06] dark:bg-neutral-900 ${className}`;
  const style = dark ? undefined : CARD_SHADOW;
  if (onPress) {
    return (
      <Pressable onPress={onPress} accessibilityLabel={accessibilityLabel} className={`${base} active:opacity-80`} style={style}>
        {children}
      </Pressable>
    );
  }
  return (
    <View className={base} style={style}>
      {children}
    </View>
  );
}
