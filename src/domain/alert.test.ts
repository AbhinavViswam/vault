import { beforeEach, describe, expect, test } from '@jest/globals';

import {
  clearAlerts,
  dismissCurrentAlert,
  enqueueAlert,
  getCurrentAlert,
  layoutAlertButtons,
  resolveAlertAppearance,
  subscribeAlerts,
} from './alert';

beforeEach(() => clearAlerts());

describe('resolveAlertAppearance', () => {
  test('destructive button selects danger tone and contextual delete icon', () => {
    const res = resolveAlertAppearance('Delete “HDFC FD”?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive' },
    ]);
    expect(res).toEqual({ tone: 'danger', icon: 'delete' });
  });

  test('Restored notice selects success tone and check_circle icon', () => {
    const res = resolveAlertAppearance('Restored', [{ text: 'OK' }]);
    expect(res).toEqual({ tone: 'success', icon: 'check_circle' });
  });

  test('notification and failure titles pick warn tone and matching icons', () => {
    expect(resolveAlertAppearance('Notifications are off', [{ text: 'OK' }])).toEqual({
      tone: 'warn',
      icon: 'notifications_off',
    });
    expect(resolveAlertAppearance('Restore failed', [{ text: 'OK' }])).toEqual({
      tone: 'warn',
      icon: 'warning',
    });
    expect(resolveAlertAppearance('Sync failed', [{ text: 'OK' }])).toEqual({
      tone: 'warn',
      icon: 'cloud_sync',
    });
  });

  test('explicit icon and tone options override inferred defaults', () => {
    const res = resolveAlertAppearance(
      'FD has matured',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Close', style: 'destructive' },
      ],
      { icon: 'savings', tone: 'brand' }
    );
    expect(res).toEqual({ tone: 'brand', icon: 'savings' });
  });
});

describe('layoutAlertButtons', () => {
  test('defaults empty buttons to a single OK button', () => {
    expect(layoutAlertButtons([])).toEqual({ stacked: false, ordered: [{ text: 'OK' }] });
  });

  test('places two short Cancel + Action buttons side-by-side with Cancel on the left', () => {
    const res = layoutAlertButtons([
      { text: 'Delete', style: 'destructive' },
      { text: 'Cancel', style: 'cancel' },
    ]);
    expect(res.stacked).toBe(false);
    expect(res.ordered.map((b) => b.text)).toEqual(['Cancel', 'Delete']);
  });

  test('stacks two long-label buttons vertically', () => {
    const res = layoutAlertButtons([
      { text: 'Use Drive data' },
      { text: 'Use this device', style: 'destructive' },
    ]);
    expect(res.stacked).toBe(true);
    expect(res.ordered.map((b) => b.text)).toEqual(['Use Drive data', 'Use this device']);
  });

  test('stacks 3+ buttons vertically and puts Cancel last', () => {
    const res = layoutAlertButtons([
      { text: 'Cancel', style: 'cancel' },
      { text: 'Keep history' },
      { text: 'Undo everything', style: 'destructive' },
    ]);
    expect(res.stacked).toBe(true);
    expect(res.ordered.map((b) => b.text)).toEqual(['Keep history', 'Undo everything', 'Cancel']);
  });
});

describe('alert queue', () => {
  test('queues multiple alerts FIFO and notifies subscribers', () => {
    const seen: (string | null)[] = [];
    const unsub = subscribeAlerts(() => seen.push(getCurrentAlert()?.title ?? null));

    enqueueAlert('First alert');
    enqueueAlert('Second alert');
    expect(getCurrentAlert()?.title).toBe('First alert');

    dismissCurrentAlert();
    expect(getCurrentAlert()?.title).toBe('Second alert');

    dismissCurrentAlert();
    expect(getCurrentAlert()).toBeNull();
    unsub();

    expect(seen).toEqual(['First alert', 'First alert', 'Second alert', null]);
  });
});
