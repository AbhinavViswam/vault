import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { PinPad, PinSetup } from '@/components/pin-pad';
import { checkPin, setBiometricUnlock, setLockTimeout, setPin, turnOffLock, useLockState } from '@/security/app-lock';

/**
 * Set up the app lock, or change the PIN — and confirm the PIN before weakening the lock:
 * `action=off` (turn it off), `action=biometric-off`, `action=timeout&seconds=…`.
 * Someone handed the unlocked phone can't switch the lock off without knowing the PIN.
 */
export default function AppLockScreen() {
  const { action, seconds } = useLocalSearchParams<{ action?: 'off' | 'biometric-off' | 'timeout'; seconds?: string }>();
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
          title={action ? 'Enter your PIN to confirm' : 'Enter your current PIN'}
          error={error}
          resetKey={reset}
          onComplete={async (pin) => {
            const res = await checkPin(pin);
            if (res.ok && action) {
              if (action === 'off') await turnOffLock();
              else if (action === 'biometric-off') await setBiometricUnlock(false);
              else if (action === 'timeout') await setLockTimeout(Number(seconds) || 0);
              return router.back();
            }
            if (res.ok) return setVerified(true);
            setReset((r) => r + 1);
            setError(res.blockedUntil > Date.now() ? 'Too many wrong tries — wait a bit.' : 'Wrong PIN.');
          }}
        />
      )}
    </View>
  );
}
