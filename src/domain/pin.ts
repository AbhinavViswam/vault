/** App-lock rules. Pure and unit-tested. */

export const PIN_LENGTH = 4;

/** Free tries before Vault makes you wait. */
export const FREE_ATTEMPTS = 5;

/** Seconds to wait after `failed` wrong PINs: 30s, 1m, 2m, 4m… capped at 15 minutes. */
export function lockoutSeconds(failed: number) {
  if (failed < FREE_ATTEMPTS) return 0;
  return Math.min(15 * 60, 30 * 2 ** (failed - FREE_ATTEMPTS));
}

/** A PIN anyone would guess first. */
export function isWeakPin(pin: string) {
  if (/^(\d)\1+$/.test(pin)) return true; // 0000, 1111…
  const digits = pin.split('').map(Number);
  const step = digits[1] - digits[0];
  return (step === 1 || step === -1) && digits.every((d, i) => i === 0 || d - digits[i - 1] === step);
}

/** Lock again when the app was away at least `timeout` seconds. */
export function shouldRelock(awayMs: number, timeoutSeconds: number) {
  return awayMs >= timeoutSeconds * 1000;
}

export const LOCK_TIMEOUTS = [
  { seconds: 0, label: 'Immediately' },
  { seconds: 60, label: 'After 1 minute' },
  { seconds: 300, label: 'After 5 minutes' },
  { seconds: 1800, label: 'After 30 minutes' },
] as const;
