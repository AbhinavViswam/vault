import { useNavigation } from 'expo-router';
import { useRef, useState } from 'react';

/**
 * Stops double saves (fast double tap, keyboard Enter + button, slow phone).
 *
 *   const { busy, guard } = useSaveGuard();
 *   <AppButton busy={busy} onPress={guard(save)} />
 *
 * The lock is a ref, so it closes on the very first tap (state alone can let a 2nd tap through
 * before re-render). After the save it re-opens only if we're still on this screen — e.g. a
 * validation message, "save & add another", or an error. If the save navigated away it stays
 * locked, so a tap during the closing animation can't save again.
 */
export function useSaveGuard() {
  const navigation = useNavigation();
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);

  function guard<A extends unknown[]>(fn: (...args: A) => unknown) {
    return async (...args: A) => {
      if (lock.current) return;
      lock.current = true;
      setBusy(true);
      try {
        await fn(...args);
      } finally {
        if (navigation.isFocused()) {
          lock.current = false;
          setBusy(false);
        }
      }
    };
  }

  return { busy, guard };
}
