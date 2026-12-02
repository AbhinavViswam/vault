import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { PinPad, PinSetup } from '@/components/pin-pad';
import { checkPin, setPin, useLockState } from '@/security/app-lock';

/** Set up the app lock, or change the PIN (asks for the current one first). */
export default function AppLockScreen() {
  const lock = useLockState();
  const [verified, setVerified] = useState(!lock.enabled);
  const [error, setError] = useState<string | null>(null);
  const [reset, setReset] = useState(0);

  return (
    <View className="flex-1 items-center justify-center bg-canvas pb-10">
      {verified ? (
        <PinSetup
          title={lock.enabled ? 'Choose a new PIN' : 'Choose a 4-digit PIN'}
          onDone={async (pin) => {
            await setPin(pin);
            router.back();
          }}
        />
      ) : (
        <PinPad
          title="Enter your current PIN"
          error={error}
          resetKey={reset}
          onComplete={async (pin) => {
            const res = await checkPin(pin);
            if (res.ok) return setVerified(true);
            setReset((r) => r + 1);
            setError(res.blockedUntil > Date.now() ? 'Too many wrong tries — wait a bit.' : 'Wrong PIN.');
          }}
        />
      )}
    </View>
  );
}
