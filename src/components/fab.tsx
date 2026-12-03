import { router } from 'expo-router';
import { Pressable } from 'react-native';

import { useFloatingBarHeight } from './floating-tab-bar';
import { Icon } from './icon';

/** Floating "+" that opens the quick-add sheet. Place as the last child of a screen. */
export function AddFab() {
  const bottom = useFloatingBarHeight() + 14;
  return (
    <Pressable
      onPress={() => router.push('/quick-log')}
      accessibilityLabel="Add a spend or income"
      hitSlop={6}
      className="absolute right-5 h-16 w-16 items-center justify-center rounded-2xl bg-brand active:bg-brand-strong"
      style={{ bottom, boxShadow: '0px 6px 20px rgba(79, 70, 229, 0.35)' }}>
      <Icon name="add" size={32} color="#ffffff" />
    </Pressable>
  );
}
