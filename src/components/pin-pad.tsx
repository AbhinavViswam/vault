import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';

import { isWeakPin, PIN_LENGTH } from '@/domain/pin';
import { usePalette } from '@/lib/palette';

import { Icon, type IconName } from './icon';

/** 4 dots + number pad. Calls `onComplete` once all digits are in. */
export function PinPad({
  title,
  subtitle,
  error,
  disabled,
  onComplete,
  extraKey,
  resetKey,
}: {
  title: string;
  subtitle?: string;
  error?: string | null;
  disabled?: boolean;
  onComplete: (pin: string) => void;
  /** Bottom-left key, e.g. fingerprint. */
  extraKey?: { icon: IconName; label: string; onPress: () => void };
  /** Change to clear the entered digits (e.g. after a wrong PIN). */
  resetKey?: number;
}) {
  const colors = usePalette();
  const [pin, setPin] = useState('');
  const shake = useSharedValue(0);

  // Clear the digits when the parent signals a wrong PIN (adjusting state during render)…
  const [seenReset, setSeenReset] = useState(resetKey);
  if (resetKey !== seenReset) {
    setSeenReset(resetKey);
    setPin('');
  }
  // …and give the dots a shake.
  useEffect(() => {
    if (!resetKey) return;
    shake.value = withSequence(
      withTiming(-10, { duration: 50 }),
      withTiming(10, { duration: 50 }),
      withTiming(-6, { duration: 50 }),
      withTiming(0, { duration: 50 })
    );
  }, [resetKey, shake]);

  const dotsStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shake.value }] }));

  function press(d: string) {
    if (disabled || pin.length >= PIN_LENGTH) return;
    const next = pin + d;
    setPin(next);
    if (next.length === PIN_LENGTH) setTimeout(() => onComplete(next), 80);
  }

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

  return (
    <View className="w-full items-center gap-8">
      <View className="items-center gap-2 px-6">
        <Text className="text-center text-2xl font-bold text-ink">{title}</Text>
        {subtitle ? <Text className="text-center text-sm leading-5 text-muted">{subtitle}</Text> : null}
      </View>

      <Animated.View style={dotsStyle} className="flex-row gap-5" accessibilityLabel={`${pin.length} of ${PIN_LENGTH} digits entered`}>
        {Array.from({ length: PIN_LENGTH }, (_, i) => (
          <View
            key={i}
            className={`h-4 w-4 rounded-full ${i < pin.length ? 'bg-brand' : 'border-2 border-neutral-300 dark:border-neutral-600'}`}
          />
        ))}
      </Animated.View>
      <Text className="-mt-4 h-5 text-center text-sm font-medium text-expense">{error ?? ''}</Text>

      <View className="gap-4">
        {[keys.slice(0, 3), keys.slice(3, 6), keys.slice(6, 9)].map((row) => (
          <View key={row[0]} className="flex-row gap-7">
            {row.map((k) => (
              <Key key={k} label={k} onPress={() => press(k)} disabled={disabled} />
            ))}
          </View>
        ))}
        <View className="flex-row gap-7">
          {extraKey ? (
            <Pressable
              onPress={extraKey.onPress}
              accessibilityLabel={extraKey.label}
              className="h-[72px] w-[72px] items-center justify-center rounded-full active:bg-neutral-200 dark:active:bg-neutral-800">
              <Icon name={extraKey.icon} size={30} color={colors.brand} />
            </Pressable>
          ) : (
            <View className="h-[72px] w-[72px]" />
          )}
          <Key label="0" onPress={() => press('0')} disabled={disabled} />
          <Pressable
            onPress={() => setPin((p) => p.slice(0, -1))}
            accessibilityLabel="Delete"
            className="h-[72px] w-[72px] items-center justify-center rounded-full active:bg-neutral-200 dark:active:bg-neutral-800">
            <Icon name="backspace" size={26} color={colors.textMuted} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

function Key({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      className={`h-[72px] w-[72px] items-center justify-center rounded-full bg-white active:bg-brand-soft dark:bg-neutral-900 ${disabled ? 'opacity-40' : ''}`}>
      <Text className="text-3xl font-medium text-ink">{label}</Text>
    </Pressable>
  );
}

/** Choose a PIN, then type it again. */
export function PinSetup({ onDone, title = 'Choose a 4-digit PIN' }: { onDone: (pin: string) => void; title?: string }) {
  const [first, setFirst] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reset, setReset] = useState(0);

  return (
    <PinPad
      key={first === null ? 'first' : 'confirm'}
      title={first === null ? title : 'Type it again'}
      subtitle={first === null ? 'You’ll use it to open Vault. Avoid 1234 or your birth year.' : 'Just to make sure.'}
      error={error}
      resetKey={reset}
      onComplete={(pin) => {
        if (first === null) {
          if (isWeakPin(pin)) {
            setError('That one is too easy to guess — try another.');
            setReset((r) => r + 1);
            return;
          }
          setError(null);
          setReset(0); // fresh pad for the confirm step, no shake
          setFirst(pin);
        } else if (pin === first) {
          onDone(pin);
        } else {
          setFirst(null);
          setError('PINs didn’t match — start again.');
          setReset((r) => r + 1);
        }
      }}
    />
  );
}
