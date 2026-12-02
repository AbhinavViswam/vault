import type { IconName } from '@/components/icon';

export type AlertTone = 'brand' | 'danger' | 'warn' | 'success';

export type AlertButton = {
  text: string;
  style?: 'default' | 'cancel' | 'destructive';
  onPress?: () => void | Promise<void>;
};

export type AlertOptions = {
  cancelable?: boolean;
  icon?: IconName;
  tone?: AlertTone;
};

export type AlertRequest = {
  id: number;
  title: string;
  message?: string;
  buttons: AlertButton[];
  cancelable: boolean;
  icon: IconName;
  tone: AlertTone;
};

let nextId = 1;
const queue: AlertRequest[] = [];
const listeners = new Set<() => void>();

function emit() {
  for (const fn of listeners) fn();
}

/** Picks a matching tone and Material icon when the caller doesn't specify them. */
export function resolveAlertAppearance(
  title: string,
  buttons: AlertButton[],
  options?: AlertOptions
): { tone: AlertTone; icon: IconName } {
  const hasDestructive = buttons.some((b) => b.style === 'destructive');
  const tone: AlertTone =
    options?.tone ??
    (hasDestructive
      ? 'danger'
      : /restored|done|success/i.test(title)
        ? 'success'
        : /fail|couldn’t|couldn't|error|no backup|no fingerprint|notifications are off|conflict|newer changes/i.test(title)
          ? 'warn'
          : 'brand');

  if (options?.icon) return { tone, icon: options.icon };

  let icon: IconName = 'info';
  if (/notification/i.test(title)) icon = 'notifications_off';
  else if (/fingerprint/i.test(title)) icon = 'fingerprint';
  else if (/erase/i.test(title)) icon = 'delete_forever';
  else if (/restored/i.test(title)) icon = 'check_circle';
  else if (/disconnect|no backup/i.test(title)) icon = 'cloud_off';
  else if (/drive|backup|sync|overwrite/i.test(title)) icon = 'cloud_sync';
  else if (/lock/i.test(title)) icon = 'lock_open';
  else if (/unpaid/i.test(title)) icon = 'event_busy';
  else if (/delete|remove|stop tracking/i.test(title)) icon = 'delete';
  else if (/autostart/i.test(title)) icon = 'rocket_launch';
  else if (/matured|withdraw/i.test(title)) icon = 'savings';
  else if (tone === 'danger' || tone === 'warn') icon = 'warning';
  else if (tone === 'success') icon = 'check_circle';

  return { tone, icon };
}

/** Splits and orders buttons for 1-button, 2-button side-by-side, or vertical stacked layouts. */
export function layoutAlertButtons(buttons: AlertButton[]): { stacked: boolean; ordered: AlertButton[] } {
  const list: AlertButton[] = buttons.length > 0 ? buttons : [{ text: 'OK' }];
  if (list.length === 1) return { stacked: false, ordered: list };

  if (list.length === 2) {
    const cancel = list.find((b) => b.style === 'cancel');
    const other = list.find((b) => b !== cancel);
    if (cancel && other && cancel.text.length <= 12 && other.text.length <= 13) {
      return { stacked: false, ordered: [cancel, other] };
    }
  }

  const nonCancel = list.filter((b) => b.style !== 'cancel');
  const cancels = list.filter((b) => b.style === 'cancel');
  return { stacked: true, ordered: [...nonCancel, ...cancels] };
}

/** Enqueues a Vault alert request and notifies active UI hosts. */
export function enqueueAlert(title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions): void {
  const resolvedButtons = buttons && buttons.length > 0 ? buttons : [{ text: 'OK' }];
  const { tone, icon } = resolveAlertAppearance(title, resolvedButtons, options);
  queue.push({
    id: nextId++,
    title,
    message,
    buttons: resolvedButtons,
    cancelable: options?.cancelable ?? true,
    icon,
    tone,
  });
  emit();
}

/** Dismisses the currently visible alert (if any) and advances the queue. */
export function dismissCurrentAlert(): void {
  if (queue.length === 0) return;
  queue.shift();
  emit();
}

/** Snapshot getter for `useSyncExternalStore`. */
export function getCurrentAlert(): AlertRequest | null {
  return queue[0] ?? null;
}

/** Subscription helper for `useSyncExternalStore`. */
export function subscribeAlerts(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Clears any pending alerts (useful in tests). */
export function clearAlerts(): void {
  if (queue.length === 0) return;
  queue.length = 0;
  emit();
}
