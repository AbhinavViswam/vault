import { describe, expect, it } from '@jest/globals';

import { isWeakPin, lockoutSeconds, shouldRelock } from './pin';

describe('lockoutSeconds', () => {
  it('gives 5 free tries, then doubles the wait up to 15 minutes', () => {
    expect(lockoutSeconds(4)).toBe(0);
    expect(lockoutSeconds(5)).toBe(30);
    expect(lockoutSeconds(6)).toBe(60);
    expect(lockoutSeconds(8)).toBe(240);
    expect(lockoutSeconds(30)).toBe(900);
  });
});

describe('isWeakPin', () => {
  it('flags repeats and straight runs', () => {
    expect(isWeakPin('0000')).toBe(true);
    expect(isWeakPin('1234')).toBe(true);
    expect(isWeakPin('9876')).toBe(true);
    expect(isWeakPin('2580')).toBe(false);
    expect(isWeakPin('1235')).toBe(false);
  });
});

it('relocks only after the timeout', () => {
  expect(shouldRelock(500, 0)).toBe(true);
  expect(shouldRelock(59_000, 60)).toBe(false);
  expect(shouldRelock(60_000, 60)).toBe(true);
});
