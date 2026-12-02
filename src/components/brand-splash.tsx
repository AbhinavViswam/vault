import { Image } from 'expo-image';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

// Keep the system splash up until our own (identical) one has drawn, so there's no flash.
SplashScreen.preventAutoHideAsync().catch(() => {});

const TILE = 96; // matches `imageWidth` of the expo-splash-screen plugin in app.json

/**
 * Continues the system splash (icon only on Android 12+) with the "Vault" wordmark,
 * then fades away into the app. Shown once per cold start.
 */
export function BrandSplash() {
  const reduceMotion = useReducedMotion();
  const [done, setDone] = useState(false);
  const word = useSharedValue(0);
  const fade = useSharedValue(1);

  useEffect(() => {
    const finish = () => setDone(true);
    word.value = withTiming(1, { duration: reduceMotion ? 0 : 380, easing: Easing.out(Easing.cubic) });
    fade.value = withDelay(
      reduceMotion ? 300 : 900,
      withTiming(0, { duration: reduceMotion ? 0 : 280 }, (ok) => {
        if (ok) runOnJS(finish)();
      })
    );
  }, [word, fade, reduceMotion]);

  const wordStyle = useAnimatedStyle(() => ({
    opacity: word.value,
    transform: [{ translateY: (1 - word.value) * 8 }],
  }));
  const rootStyle = useAnimatedStyle(() => ({ opacity: fade.value }));

  if (done) return null;
  return (
    <Animated.View
      pointerEvents="none"
      style={rootStyle}
      className="absolute inset-0 items-center justify-center bg-canvas"
      onLayout={() => SplashScreen.hideAsync().catch(() => {})}>
      <Image source={require('../../assets/images/splash-icon.png')} style={{ width: TILE, height: TILE }} />
      <Animated.View
        style={[wordStyle, { position: 'absolute', top: '50%', marginTop: TILE / 2 + 24 }]}
        className="items-center"
        pointerEvents="none">
        <Text className="text-3xl font-bold tracking-tight text-ink">Vault</Text>
        <Text className="mt-1 text-sm text-muted">Your money, planned.</Text>
      </Animated.View>
    </Animated.View>
  );
}
