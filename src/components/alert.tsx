import { useEffect, useSyncExternalStore } from 'react';
import { Modal, Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import {
  dismissCurrentAlert,
  enqueueAlert,
  getCurrentAlert,
  layoutAlertButtons,
  subscribeAlerts,
  type AlertButton,
  type AlertOptions,
  type AlertRequest,
  type AlertTone,
} from '@/domain/alert';
import { usePalette } from '@/lib/palette';

import { Icon } from './icon';

export type { AlertButton, AlertOptions, AlertTone };

/** Shows Vault's themed alert dialog (drop-in replacement for RN's `Alert.alert`). */
export function showAlert(title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions): void {
  enqueueAlert(title, message, buttons, options);
}

/** Global host that displays queued Vault alerts on top of screens and the app lock. */
export function AlertHost() {
  const current = useSyncExternalStore(subscribeAlerts, getCurrentAlert, () => null);
  if (!current) return null;
  return <AlertDialog key={current.id} request={current} />;
}

function AlertDialog({ request }: { request: AlertRequest }) {
  const colors = usePalette();
  const dark = useColorScheme() === 'dark';
  const reduceMotion = useReducedMotion();
  const scale = useSharedValue(reduceMotion ? 1 : 0.92);
  const opacity = useSharedValue(reduceMotion ? 1 : 0);

  useEffect(() => {
    scale.value = withSpring(1, { damping: 16, stiffness: 220 });
    opacity.value = withTiming(1, { duration: 150 });
  }, [scale, opacity]);

  const cardStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }], opacity: opacity.value }));

  const tonePalette: Record<AlertTone, { accent: string; fill: string; soft: string }> = {
    brand: { accent: colors.brand, fill: colors.brandFill, soft: colors.brandSoft },
    danger: {
      accent: dark ? '#fb7185' : '#e11d48',
      fill: '#e11d48',
      soft: dark ? 'rgba(225,29,72,0.18)' : 'rgba(225,29,72,0.10)',
    },
    warn: {
      accent: dark ? '#fbbf24' : '#d97706',
      fill: '#d97706',
      soft: dark ? 'rgba(217,119,6,0.18)' : 'rgba(217,119,6,0.12)',
    },
    success: {
      accent: dark ? '#4ade80' : '#16a34a',
      fill: '#16a34a',
      soft: dark ? 'rgba(22,163,74,0.18)' : 'rgba(22,163,74,0.12)',
    },
  };
  const palette = tonePalette[request.tone];
  const { stacked, ordered } = layoutAlertButtons(request.buttons);
  const hasDestructive = ordered.some((b) => b.style === 'destructive');

  function press(btn: AlertButton) {
    const fn = btn.onPress;
    dismissCurrentAlert();
    fn?.();
  }

  function dismiss() {
    if (!request.cancelable) return;
    const cancelBtn = request.buttons.find((b) => b.style === 'cancel');
    const fn = cancelBtn?.onPress;
    dismissCurrentAlert();
    fn?.();
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={dismiss} statusBarTranslucent navigationBarTranslucent>
      <View className="flex-1 items-center justify-center bg-black/50 px-7">
        <Pressable style={StyleSheet.absoluteFill} onPress={dismiss} accessibilityLabel="Dismiss alert" />
        <Animated.View
          style={[cardStyle, { boxShadow: '0px 16px 40px rgba(24,24,27,0.28)' }]}
          className="w-full max-w-[360px] items-center gap-3 rounded-[28px] border border-neutral-200/70 bg-white p-6 dark:border-neutral-800 dark:bg-neutral-900"
          accessibilityRole="alert"
          accessibilityLabel={request.message ? `${request.title}. ${request.message}` : request.title}>
          <View className="h-14 w-14 items-center justify-center rounded-2xl" style={{ backgroundColor: palette.soft }}>
            <Icon name={request.icon} size={28} color={palette.accent} />
          </View>

          <View className="w-full gap-1.5 px-1">
            <Text className="text-center text-xl font-bold leading-7 text-ink dark:text-neutral-50">{request.title}</Text>
            {!!request.message && (
              <Text className="text-center text-[15px] leading-6 text-muted">{request.message}</Text>
            )}
          </View>

          <View className={`mt-2 w-full ${stacked ? 'gap-2' : 'flex-row gap-2.5'}`}>
            {ordered.map((btn, i) => {
              const isCancel = btn.style === 'cancel';
              const isDestructive = btn.style === 'destructive';

              let bg: string = palette.fill;
              let fg = '#ffffff';
              let heightClass = 'min-h-12';

              if (isDestructive) {
                bg = '#e11d48';
                fg = '#ffffff';
              } else if (isCancel && stacked) {
                bg = 'transparent';
                fg = colors.textMuted;
                heightClass = 'min-h-11';
              } else if (isCancel) {
                bg = dark ? '#272432' : '#f4f4f5';
                fg = colors.text;
              } else if (stacked && hasDestructive) {
                bg = dark ? '#272432' : '#f4f4f5';
                fg = colors.text;
              }

              return (
                <Pressable
                  key={`${i}-${btn.text}`}
                  onPress={() => press(btn)}
                  accessibilityRole="button"
                  className={`${heightClass} ${stacked ? 'w-full' : 'flex-1'} items-center justify-center rounded-2xl px-4 active:opacity-80`}
                  style={{ backgroundColor: bg }}>
                  <Text className="text-center text-[15px] font-semibold" style={{ color: fg }} numberOfLines={1}>
                    {btn.text}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}
