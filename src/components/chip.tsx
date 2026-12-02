import { Pressable, Text } from 'react-native';

/** Rounded choice chip; violet when selected. */
export function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      className={`rounded-full px-4 py-2 active:opacity-70 ${selected ? 'bg-brand' : 'bg-white dark:bg-neutral-800'}`}>
      <Text className={`text-sm font-medium ${selected ? 'text-white' : 'text-neutral-800 dark:text-neutral-200'}`}>{label}</Text>
    </Pressable>
  );
}
