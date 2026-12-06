import * as Crypto from 'expo-crypto';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';

import { elapsedRealtime, setHiddenInRecents } from '@/lib/native';
import { AppState } from 'react-native';

import { FREE_ATTEMPTS, lockoutSeconds, shouldRelock } from '@/domain/pin';

/**
 * App lock. The PIN hash lives in the Android Keystore-backed SecureStore — never in the
 * database, so it isn't part of the Google Drive backup.
 */

const KEY = 'vault.applock';

type Config = {
  enabled: boolean;
  salt: string;
  hash: string;
  biometric: boolean;
  /** Seconds away before locking again. */
  timeout: number;
  failed: number;
  /** Epoch ms until which PIN entry is blocked. */
  blockedUntil: number;
  /**
   * The same wait on the phone's since-boot clock, which moving the date/time can't skip.
   * `from` tells us if the phone rebooted since (then only the wall clock is left to go by).
   */
  blockedUptime?: { from: number; until: number };
};

const EMPTY: Config = { enabled: false, salt: '', hash: '', biometric: false, timeout: 0, failed: 0, blockedUntil: 0 };

export type LockState = {
  ready: boolean;
  enabled: boolean;
  locked: boolean;
  biometric: boolean;
  timeout: number;
  blockedUntil: number;
};

let config: Config = EMPTY;
let state: LockState = { ready: false, enabled: false, locked: false, biometric: false, timeout: 0, blockedUntil: 0 };
const listeners = new Set<() => void>();
let hiddenInRecents: boolean | null = null;

function emit() {
  // App lock on → keep balances out of the recent-apps preview.
  if (hiddenInRecents !== config.enabled) {
    hiddenInRecents = config.enabled;
    void setHiddenInRecents(config.enabled);
  }
  state = {
    ...state,
    enabled: config.enabled,
    biometric: config.biometric,
    timeout: config.timeout,
    blockedUntil: config.blockedUntil,
  };
  listeners.forEach((l) => l());
}

export function useLockState() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state
  );
}

async function save(next: Config) {
  config = next;
  await SecureStore.setItemAsync(KEY, JSON.stringify(next));
  emit();
}

async function hashPin(pin: string, salt: string) {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${salt}:${pin}`);
}

// ── Start-up and auto-lock ────────────────────────────────────────

let awaySince: number | null = null;
/** True while a system prompt (fingerprint / phone PIN) is on screen — it pauses the app. */
let systemPromptOpen = false;

/** Current setting, outside React (e.g. the rescue screen right after initAppLock). */
export function isLockEnabled() {
  return config.enabled;
}

export async function initAppLock() {
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    config = raw ? { ...EMPTY, ...(JSON.parse(raw) as Partial<Config>) } : EMPTY;
  } catch {
    config = EMPTY;
  }
  state = { ...state, ready: true, locked: config.enabled };
  emit();
}

AppState.addEventListener('change', (s) => {
  if (!config.enabled || systemPromptOpen) return;
  if (s === 'background') {
    awaySince = Date.now();
    // Locking right away also hides your numbers in the recent-apps screen.
    if (config.timeout === 0) {
      state = { ...state, locked: true };
      emit();
    }
  } else if (s === 'active' && awaySince !== null) {
    if (shouldRelock(Date.now() - awaySince, config.timeout)) state = { ...state, locked: true };
    awaySince = null;
    emit();
  }
});

function unlock() {
  state = { ...state, locked: false };
  emit();
}

// ── PIN ───────────────────────────────────────────────────────────

/** Sets (or changes) the PIN and turns the lock on. */
export async function setPin(pin: string) {
  const salt = Crypto.randomUUID();
  await save({ ...config, enabled: true, salt, hash: await hashPin(pin, salt), failed: 0, blockedUntil: 0, blockedUptime: undefined });
  unlock();
}

export type PinResult = { ok: true } | { ok: false; triesLeft: number; blockedUntil: number };

/** Ms of wrong-PIN wait left — by the since-boot clock when possible, so changing the time doesn't help. */
function waitLeftMs() {
  const up = elapsedRealtime();
  const b = config.blockedUptime;
  if (b && up !== null && up >= b.from) return Math.max(0, b.until - up);
  return Math.max(0, config.blockedUntil - Date.now());
}

export async function checkPin(pin: string): Promise<PinResult> {
  const left = waitLeftMs();
  if (left > 0) {
    // Keep the on-screen countdown honest even if the clock was moved.
    if (Math.abs(config.blockedUntil - (Date.now() + left)) > 2000) await save({ ...config, blockedUntil: Date.now() + left });
    return { ok: false, triesLeft: 0, blockedUntil: config.blockedUntil };
  }
  if ((await hashPin(pin, config.salt)) === config.hash) {
    await save({ ...config, failed: 0, blockedUntil: 0, blockedUptime: undefined });
    unlock();
    return { ok: true };
  }
  const failed = config.failed + 1;
  const wait = lockoutSeconds(failed);
  const blockedUntil = wait ? Date.now() + wait * 1000 : 0;
  const up = elapsedRealtime();
  const blockedUptime = wait && up !== null ? { from: up, until: up + wait * 1000 } : undefined;
  await save({ ...config, failed, blockedUntil, blockedUptime });
  return { ok: false, triesLeft: Math.max(0, FREE_ATTEMPTS - failed), blockedUntil };
}

export async function turnOffLock() {
  await save(EMPTY);
  unlock();
}

export async function setLockTimeout(seconds: number) {
  await save({ ...config, timeout: seconds });
}

// ── Fingerprint / face / phone screen lock ───────────────────────

export type BiometricSupport = 'ready' | 'not-enrolled' | 'none';

export async function biometricSupport(): Promise<BiometricSupport> {
  if (!(await LocalAuthentication.hasHardwareAsync())) return 'none';
  return (await LocalAuthentication.isEnrolledAsync()) ? 'ready' : 'not-enrolled';
}

/** Whether the phone itself has a screen lock (PIN, pattern, password or biometrics). */
export async function phoneHasScreenLock() {
  return (await LocalAuthentication.getEnrolledLevelAsync()) !== LocalAuthentication.SecurityLevel.NONE;
}

export type BiometricResult = { ok: true } | { ok: false; error: string };

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Closed this fast without the user doing anything → the phone dismissed it, not the user. */
const INSTANT_CLOSE_MS = 700;

async function promptOnce(options: LocalAuthentication.LocalAuthenticationOptions): Promise<BiometricResult & { ms: number }> {
  const started = Date.now();
  try {
    const res = await LocalAuthentication.authenticateAsync(options);
    return res.success ? { ok: true, ms: Date.now() - started } : { ok: false, error: res.error, ms: Date.now() - started };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'unknown', ms: Date.now() - started };
  }
}

/**
 * Shows the system fingerprint prompt.
 * - Clears any prompt that got stuck (otherwise every new request is refused).
 * - Waits a moment first: phones with an in-display sensor (e.g. Samsung A-series) close the prompt
 *   at once if it opens while the finger that tapped the button is still on the screen.
 * - If it still closes instantly, tries once more.
 */
async function prompt(options: LocalAuthentication.LocalAuthenticationOptions): Promise<BiometricResult> {
  systemPromptOpen = true;
  try {
    await LocalAuthentication.cancelAuthenticate().catch(() => {});
    await wait(350);
    let res = await promptOnce(options);
    if (!res.ok && (res.error === 'user_cancel' || res.error === 'app_cancel' || res.error === 'system_cancel') && res.ms < INSTANT_CLOSE_MS) {
      await wait(500);
      res = await promptOnce(options);
    }
    return res.ok ? { ok: true } : { ok: false, error: res.error };
  } finally {
    // The app reports "active" again just after the prompt closes.
    setTimeout(() => {
      systemPromptOpen = false;
    }, 800);
  }
}

/** A short, human reason for a failed fingerprint check, or null when the user just cancelled. */
export function biometricErrorMessage(error: string): string | null {
  switch (error) {
    case 'user_cancel':
    case 'app_cancel':
    case 'system_cancel':
      return null;
    case 'lockout':
      return 'Too many tries. Unlock your phone once with its PIN or pattern, then try again.';
    case 'not_enrolled':
    case 'passcode_not_set':
      return 'Your phone needs a screen lock and a fingerprint first (Settings → Security and privacy → Biometrics).';
    case 'not_available':
      return 'Your phone says the fingerprint sensor isn’t available to apps right now. Check Settings → Security and privacy → Biometrics, then try again.';
    case 'timeout':
      return 'The fingerprint window timed out. Try again.';
    default:
      return `Couldn’t confirm your fingerprint (${error}). Please try again.`;
  }
}

/** Fingerprint/face only — the quick way in. */
export async function unlockWithBiometrics() {
  const res = await prompt({
    promptMessage: 'Unlock Vault',
    cancelLabel: 'Use PIN',
    disableDeviceFallback: true,
  });
  if (res.ok) {
    await save({ ...config, failed: 0, blockedUntil: 0, blockedUptime: undefined });
    unlock();
  }
  return res;
}

/** Confirms with the phone's own lock (fingerprint, or phone PIN/pattern) — used for "Forgot PIN". */
export async function verifyWithPhoneLock(message: string) {
  return (await prompt({ promptMessage: message, disableDeviceFallback: false })).ok;
}

/** Turns fingerprint unlock on (after a successful fingerprint check) or off. */
export async function setBiometricUnlock(on: boolean): Promise<BiometricResult> {
  if (on) {
    const res = await prompt({ promptMessage: 'Confirm your fingerprint', cancelLabel: 'Cancel', disableDeviceFallback: true });
    if (!res.ok) return res;
  }
  await save({ ...config, biometric: on });
  return { ok: true };
}
