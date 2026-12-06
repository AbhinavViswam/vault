import { router } from 'expo-router';
import { Text, View } from 'react-native';

import { AppButton } from './button';

/** Shown when a screen is opened for something that no longer exists (deleted, old link, restore). */
export function RemovedNotice({ what = 'This' }: { what?: string }) {
  return (
    <View className="flex-1 items-center justify-center gap-4 bg-canvas p-6 dark:bg-neutral-950">
      <Text className="text-center text-base text-muted">{what} was removed.</Text>
      <AppButton variant="outlined" label="Go back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
    </View>
  );
}
