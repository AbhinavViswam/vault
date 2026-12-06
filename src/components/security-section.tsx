import { router } from 'expo-router';
import { useEffect, useState } from 'react';

import { LOCK_TIMEOUTS } from '@/domain/pin';
import {
  biometricErrorMessage,
  biometricSupport,
  setBiometricUnlock,
  useLockState,
  type BiometricSupport,
} from '@/security/app-lock';

import { showAlert } from './alert';
import { ChoiceSheet, ListSection, NavRow, ToggleRow } from './list';

/** Settings → Security: PIN lock, fingerprint, auto-lock delay. */
export function SecuritySection() {
  const lock = useLockState();
  const [support, setSupport] = useState<BiometricSupport | null>(null);
  const [choosing, setChoosing] = useState(false);

  useEffect(() => {
    biometricSupport().then(setSupport, () => setSupport('none'));
  }, []);

  function onToggleLock(on: boolean) {
    if (on) return router.push('/app-lock');
    showAlert('Turn off app lock?', 'Anyone who opens this phone will be able to see your money in Vault.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Turn off',
        style: 'destructive',
        onPress: () => router.push({ pathname: '/app-lock', params: { action: 'off' } }),
      },
    ]);
  }

  async function onToggleBiometric(on: boolean) {
    // Turning fingerprint off weakens the lock → confirm with the PIN first.
    if (!on) return router.push({ pathname: '/app-lock', params: { action: 'biometric-off' } });
    if (support === 'not-enrolled') {
      showAlert('No fingerprint set up', 'Add a fingerprint in your phone’s Settings → Security first.');
      return;
    }
    const res = await setBiometricUnlock(true);
    const reason = res.ok ? null : biometricErrorMessage(res.error);
    if (reason) showAlert('Fingerprint not turned on', reason);
  }

  const timeoutLabel = LOCK_TIMEOUTS.find((t) => t.seconds === lock.timeout)?.label ?? 'Immediately';

  return (
    <>
      <ListSection
        title="Security"
        footer={
          lock.enabled
            ? 'Forgot your PIN? Tap “Forgot PIN?” on the lock screen and unlock with your phone’s own screen lock.'
            : 'Ask for a PIN (or fingerprint) every time Vault opens.'
        }>
        <ToggleRow
          icon="lock"
          label="App lock"
          detail={lock.enabled ? '4-digit PIN' : undefined}
          value={lock.enabled}
          onChange={onToggleLock}
        />
        {lock.enabled && support !== 'none' && support !== null && (
          <ToggleRow icon="fingerprint" label="Unlock with fingerprint" value={lock.biometric} onChange={onToggleBiometric} />
        )}
        {lock.enabled && <NavRow icon="timer" label="Lock" value={timeoutLabel} onPress={() => setChoosing(true)} />}
        {lock.enabled && <NavRow icon="password" label="Change PIN" onPress={() => router.push('/app-lock')} />}
      </ListSection>
      <ChoiceSheet
        visible={choosing}
        title="Lock Vault"
        options={LOCK_TIMEOUTS.map((t) => ({ value: t.seconds as number, label: t.label }))}
        value={lock.timeout}
        onSelect={(v) =>
          v === lock.timeout
            ? undefined
            : router.push({ pathname: '/app-lock', params: { action: 'timeout', seconds: String(v) } })
        }
        onClose={() => setChoosing(false)}
      />
    </>
  );
}
