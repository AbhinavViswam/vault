import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { ActivityIndicator, BackHandler, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  biometricSupport,
  checkPin,
  initAppLock,
  phoneHasScreenLock,
  setPin,
  biometricErrorMessage,
  unlockWithBiometrics,
  useLockState,
  verifyWithPhoneLock,
} from '@/security/app-lock';
import { canBackUpBeforeErase, eraseThisPhone } from '@/security/erase';
import { usePalette } from '@/lib/palette';

import { showAlert } from './alert';
import { AppButton } from './button';
import { Icon } from './icon';
import { PinPad, PinSetup } from './pin-pad';

/** Covers the whole app while it's locked. Mounted once in the root layout. */
export function AppLockGate() {
  const lock = useLockState();
  useEffect(() => {
    initAppLock();
  }, []);

  if (!lock.ready || !lock.locked) return null;
  return (
    <Modal visible animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={() => BackHandler.exitApp()}>
      <LockScreen />
    </Modal>
  );
}

type Mode = 'pin' | 'forgot' | 'new-pin' | 'erasing';

export function LockScreen({ initialMode = 'pin' }: { initialMode?: Mode }) {
  const colors = usePalette();
  const lock = useLockState();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [error, setError] = useState<string | null>(null);
  const [reset, setReset] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [canBio, setCanBio] = useState(false);

  const blocked = lock.blockedUntil > now;

  // Tick while blocked so the countdown updates.
  useEffect(() => {
    if (!blocked) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [blocked]);

  // Offer the fingerprint straight away.
  useEffect(() => {
    if (!lock.biometric) return;
    biometricSupport().then((s) => {
      const ok = s === 'ready';
      setCanBio(ok);
      if (ok) unlockWithBiometrics();
    });
  }, [lock.biometric]);

  async function tryFingerprint() {
    const res = await unlockWithBiometrics();
    if (!res.ok) setError(biometricErrorMessage(res.error));
  }

  async function onPin(pin: string) {
    const res = await checkPin(pin);
    if (res.ok) return;
    setNow(Date.now());
    setReset((r) => r + 1);
    setError(
      res.blockedUntil > Date.now()
        ? 'Too many wrong tries.'
        : `Wrong PIN. ${res.triesLeft} ${res.triesLeft === 1 ? 'try' : 'tries'} left before a short wait.`
    );
  }

  if (mode === 'forgot') return <Forgot onBack={() => setMode('pin')} onVerified={() => setMode('new-pin')} onErasing={() => setMode('erasing')} />;
  if (mode === 'erasing')
    return (
      <View className="flex-1 items-center justify-center gap-3 bg-canvas">
        <ActivityIndicator color={colors.brand} />
        <Text className="text-base text-muted">Backing up and erasing…</Text>
      </View>
    );

  const secondsLeft = Math.max(0, Math.ceil((lock.blockedUntil - now) / 1000));

  return (
    <SafeAreaView className="flex-1 bg-canvas">
      <View className="flex-1 items-center justify-center gap-6">
        <View className="h-16 w-16 items-center justify-center rounded-2xl bg-brand">
          <Icon name={mode === 'new-pin' ? 'lock_reset' : 'lock'} size={32} color="#ffffff" />
        </View>
        {mode === 'new-pin' ? (
          <PinSetup title="Choose a new PIN" onDone={(pin) => setPin(pin)} />
        ) : (
          <PinPad
            title="Enter your Vault PIN"
            subtitle={blocked ? `Try again in ${formatWait(secondsLeft)}` : undefined}
            error={blocked ? null : error}
            disabled={blocked}
            resetKey={reset}
            onComplete={onPin}
            extraKey={canBio ? { icon: 'fingerprint', label: 'Unlock with fingerprint', onPress: tryFingerprint } : undefined}
          />
        )}
      </View>
      {mode === 'pin' && (
        <Pressable onPress={() => setMode('forgot')} hitSlop={12} className="items-center pb-6 active:opacity-60">
          <Text className="text-base font-semibold text-brand">Forgot PIN?</Text>
        </Pressable>
      )}
    </SafeAreaView>
  );
}

function formatWait(s: number) {
  return s >= 60 ? `${Math.ceil(s / 60)} min` : `${s} s`;
}

function Forgot({ onBack, onVerified, onErasing }: { onBack: () => void; onVerified: () => void; onErasing: () => void }) {
  const db = useSQLiteContext();
  const colors = usePalette();
  const [hasPhoneLock, setHasPhoneLock] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);
  const backUp = canBackUpBeforeErase();

  useEffect(() => {
    phoneHasScreenLock().then(setHasPhoneLock, () => setHasPhoneLock(false));
  }, []);

  async function verifyPhone() {
    const ok = await verifyWithPhoneLock('Verify it’s you to reset your Vault PIN');
    if (ok) onVerified();
    else setFailed(true);
  }

  function confirmErase() {
    showAlert(
      'Erase Vault on this phone?',
      backUp
        ? 'Vault will back up to Google Drive first, then delete everything on this phone and sign out of Google. To get your data back, set Vault up again and connect the same Google account.'
        : 'Google Drive sync isn’t set up, so everything in Vault on this phone will be lost for good. This can’t be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Erase',
          style: 'destructive',
          onPress: async () => {
            onErasing();
            try {
              await eraseThisPhone(db);
              router.replace('/onboarding');
            } catch (e) {
              onBack();
              showAlert('Couldn’t erase', e instanceof Error ? e.message : String(e));
            }
          },
        },
      ]
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-canvas">
      <ScrollView contentContainerClassName="gap-5 p-5">
        <Pressable onPress={onBack} hitSlop={12} className="flex-row items-center gap-1 self-start active:opacity-60">
          <Icon name="arrow_back" size={22} color={colors.text} />
          <Text className="text-base font-semibold text-ink">Back</Text>
        </Pressable>
        <View className="gap-1">
          <Text className="text-2xl font-bold text-ink">Forgot your PIN?</Text>
          <Text className="text-base leading-6 text-muted">Prove it’s your phone and set a new one.</Text>
        </View>

        <View className="gap-3 rounded-3xl bg-white p-5 dark:bg-neutral-900">
          <View className="flex-row items-center gap-3">
            <View className="h-11 w-11 items-center justify-center rounded-2xl bg-brand-soft">
              <Icon name="phonelink_lock" size={24} color={colors.brand} />
            </View>
            <Text className="flex-1 text-lg font-bold text-ink">Use your phone’s screen lock</Text>
          </View>
          <Text className="text-sm leading-5 text-muted">
            Unlock with the fingerprint, PIN or pattern you use to open this phone. Your data stays exactly as it is.
          </Text>
          {hasPhoneLock === false ? (
            <Text className="text-sm font-medium text-expense">This phone has no screen lock set, so this option isn’t available.</Text>
          ) : (
            <AppButton label="Verify with screen lock" icon="fingerprint" onPress={verifyPhone} disabled={hasPhoneLock === null} />
          )}
          {failed && <Text className="text-sm text-expense">Couldn’t verify — try again.</Text>}
        </View>

        <View className="gap-3 rounded-3xl bg-white p-5 dark:bg-neutral-900">
          <View className="flex-row items-center gap-3">
            <View className="h-11 w-11 items-center justify-center rounded-2xl bg-expense/10">
              <Icon name="restart_alt" size={24} color="#e11d48" />
            </View>
            <Text className="flex-1 text-lg font-bold text-ink">Erase and start again</Text>
          </View>
          <Text className="text-sm leading-5 text-muted">
            {backUp
              ? 'Last resort. Vault backs up to Google Drive, wipes this phone, and you restore by connecting the same Google account.'
              : 'Last resort. Google Drive sync isn’t set up, so your Vault data on this phone would be lost.'}
          </Text>
          <AppButton label="Erase Vault on this phone" variant="outlined" color="#e11d48" onPress={confirmErase} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
