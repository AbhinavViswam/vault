import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useEffect, useRef, useState } from 'react';
import { Keyboard, Platform, Pressable, Text, useColorScheme, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { usePalette } from '@/lib/palette';

import { Icon, type IconName } from './icon';

export const FLOATING_BAR_HEIGHT = 64;
export const FLOATING_BAR_GAP = 12;
const TRACK_PADDING = 6;

type TabMeta = { label: string; icon: IconName };

const TAB_META: Record<string, TabMeta> = {
  index: { label: 'Today', icon: 'today' },
  plan: { label: 'Plan', icon: 'pie_chart' },
  goals: { label: 'Savings', icon: 'savings' },
  coach: { label: 'Coach', icon: 'forum' },
  activity: { label: 'Activity', icon: 'receipt_long' },
};

/** Tracks whether the software keyboard is open so floating chrome can step aside. */
export function useKeyboardVisible() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvt, () => setVisible(true));
    const hide = Keyboard.addListener(hideEvt, () => setVisible(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  return visible;
}

/** Total bottom space occupied by the floating tab bar (including safe-area inset). */
export function useFloatingBarHeight() {
  const insets = useSafeAreaInsets();
  return insets.bottom + FLOATING_BAR_GAP + FLOATING_BAR_HEIGHT;
}

/** Floating pill-shaped bottom navigation bar with an animated active indicator. */
export function FloatingTabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const colors = usePalette();
  const dark = useColorScheme() === 'dark';
  const reduceMotion = useReducedMotion();
  const keyboardVisible = useKeyboardVisible();
  const [trackWidth, setTrackWidth] = useState(0);
  const measuredRef = useRef(false);

  const count = state.routes.length || 1;
  const tabWidth = trackWidth > 0 ? trackWidth / count : 0;
  const pillX = useSharedValue(0);

  useEffect(() => {
    if (tabWidth <= 0) return;
    const target = state.index * tabWidth;
    if (!measuredRef.current || reduceMotion) {
      measuredRef.current = true;
      pillX.value = target;
      return;
    }
    pillX.value = withSpring(target, { damping: 20, stiffness: 240, mass: 0.75 });
  }, [state.index, tabWidth, reduceMotion, pillX]);

  const pillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pillX.value }],
  }));

  if (keyboardVisible) return null;

  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: 16,
        right: 16,
        bottom: insets.bottom + FLOATING_BAR_GAP,
      }}>
      <View
        style={{
          height: FLOATING_BAR_HEIGHT,
          borderRadius: FLOATING_BAR_HEIGHT / 2,
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: dark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(24, 24, 27, 0.07)',
          boxShadow: dark
            ? '0px 10px 28px rgba(0, 0, 0, 0.50)'
            : '0px 10px 28px rgba(24, 24, 27, 0.12), 0px 2px 6px rgba(24, 24, 27, 0.06)',
          elevation: 10,
          padding: TRACK_PADDING,
        }}>
        <View
          className="relative flex-1 flex-row items-center"
          onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}>
          {tabWidth > 0 && (
            <Animated.View
              pointerEvents="none"
              style={[
                pillStyle,
                {
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: 0,
                  width: tabWidth,
                  borderRadius: (FLOATING_BAR_HEIGHT - TRACK_PADDING * 2) / 2,
                  backgroundColor: colors.brandSoft,
                },
              ]}
            />
          )}

          {state.routes.map((route, index) => {
            const focused = index === state.index;
            const { options } = descriptors[route.key];
            const meta = TAB_META[route.name];
            const label =
              typeof options.title === 'string' ? options.title : (meta?.label ?? route.name);
            const icon: IconName = meta?.icon ?? 'circle';
            const tint = focused ? colors.brand : colors.textMuted;

            const onPress = () => {
              const event = emitter.emit({
                type: 'tabPress',
                target: route.key,
                canPreventDefault: true,
              });
              if (!focused && !event.defaultPrevented) {
                navigateToTab(route.key);
              }
            };

            const onLongPress = () => {
              emitter.emit({
                type: 'tabLongPress',
                target: route.key,
              });
            };

            return (
              <Pressable
                key={route.key}
                onPress={onPress}
                onLongPress={onLongPress}
                accessibilityRole="tab"
                accessibilityState={{ selected: focused }}
                accessibilityLabel={options.tabBarAccessibilityLabel ?? label}
                className="h-full flex-1 items-center justify-center rounded-full active:opacity-75"
                style={tabWidth === 0 && focused ? { backgroundColor: colors.brandSoft } : undefined}>
                <Icon name={icon} size={22} color={tint} />
                <Text
                  numberOfLines={1}
                  style={{
                    color: tint,
                    fontSize: 11,
                    fontWeight: focused ? '700' : '500',
                    marginTop: 2,
                  }}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}
