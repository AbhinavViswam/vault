import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

/** Native helpers in modules/vault-native. Missing in an older build → everything here is a safe no-op. */
type VaultNative = {
  setHiddenInRecents(hidden: boolean): Promise<void>;
  canScheduleExactAlarms(): boolean;
  openExactAlarmSettings(): Promise<void>;
  elapsedRealtime(): number;
};
const native = Platform.OS === 'android' ? requireOptionalNativeModule<VaultNative>('VaultNative') : null;

/** Blank Vault's tile in recent apps (Android 13+ keeps screenshots working; older: FLAG_SECURE). */
export async function setHiddenInRecents(hidden: boolean) {
  await native?.setHiddenInRecents(hidden).catch(() => {});
}

/** On-time reminders: true when Android lets Vault use exact alarms. null = can't tell (old build). */
export function canScheduleExactAlarms(): boolean | null {
  try {
    return native ? native.canScheduleExactAlarms() : null;
  } catch {
    return null;
  }
}

/** Opens Android's "Alarms & reminders" page for Vault. */
export async function openExactAlarmSettings() {
  await native?.openExactAlarmSettings().catch(() => {});
}

/** Ms since boot (can't be changed by moving the phone's clock). null = not available in this build. */
export function elapsedRealtime(): number | null {
  try {
    return native ? native.elapsedRealtime() : null;
  } catch {
    return null;
  }
}
