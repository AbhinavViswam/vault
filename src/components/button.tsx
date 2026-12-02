import { ActivityIndicator, Pressable, Text, useColorScheme } from 'react-native';

import { usePalette } from '@/lib/palette';

import { Icon, type IconName } from './icon';

type Props = {
  label: string;
  onPress: () => void;
  variant?: 'filled' | 'outlined' | 'text';
  /** Defaults to the brand violet. */
  color?: string;
  icon?: IconName;
  disabled?: boolean;
  busy?: boolean;
  className?: string;
};

/** The app's button — exact brand colours (Material's seed-colour buttons come out duller). */
export function AppButton({ label, onPress, variant = 'filled', color, icon, disabled, busy, className = '' }: Props) {
  const colors = usePalette();
  const dark = useColorScheme() === 'dark';
  const tint = color ?? (variant === 'filled' ? colors.brandFill : colors.brand);
  const off = disabled || busy;
  const filled = variant === 'filled';
  const offFill = dark ? '#34313f' : '#d4d4d8';
  const fg = filled ? (off && dark ? '#a1a1aa' : '#ffffff') : tint;
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityState={{ disabled: off }}
      className={`min-h-14 flex-row items-center justify-center gap-2 rounded-2xl px-5 active:opacity-80 ${className}`}
      style={{
        backgroundColor: filled ? (off ? offFill : tint) : 'transparent',
        borderWidth: variant === 'outlined' ? 1.5 : 0,
        borderColor: off ? offFill : `${tint}55`,
        opacity: off && !filled ? 0.5 : 1,
      }}>
      {busy ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {icon && <Icon name={icon} size={20} color={fg} />}
          <Text className="text-base font-semibold" style={{ color: fg }}>
            {label}
          </Text>
        </>
      )}
    </Pressable>
  );
}
