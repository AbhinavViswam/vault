import { Pressable } from 'react-native';

import { usePalette } from '@/lib/palette';

import { showAlert } from './alert';
import { Icon } from './icon';

/** Small ⓘ — tap for a short "what is this?" popup. Keep `text` to one or two short sentences. */
export function InfoButton({ title, text, size = 16 }: { title: string; text: string; size?: number }) {
  const colors = usePalette();
  return (
    <Pressable
      onPress={() => showAlert(title, text, [{ text: 'Got it' }], { icon: 'info', tone: 'brand' })}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={`What is ${title}?`}
      className="active:opacity-60">
      <Icon name="info" size={size} color={colors.textMuted} />
    </Pressable>
  );
}
