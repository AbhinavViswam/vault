import { router } from 'expo-router';
import { Pressable } from 'react-native';

import { Icon } from './icon';

/** Floating "+" that opens the quick-add sheet. Place as the last child of a screen. */
export function AddFab() {
  return (
    <Pressable
      onPress={() => router.push('/quick-log')}
      accessibilityLabel="Add a spend or income"
      hitSlop={6}
      className="absolute bottom-5 right-5 h-16 w-16 items-center justify-center rounded-2xl bg-brand active:bg-brand-strong"
      style={{ boxShadow: '0px 6px 20px rgba(124, 58, 237, 0.35)' }}>
      <Icon name="add" size={32} color="#ffffff" />
    </Pressable>
  );
}
