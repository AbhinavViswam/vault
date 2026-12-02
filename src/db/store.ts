import { type SQLiteDatabase, useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState, useSyncExternalStore } from 'react';

/**
 * Tiny change bus: every write calls `notifyDataChanged()`, and every `useQuery`
 * re-runs when the version bumps. Keeps all screens in sync without a state library.
 */
let version = 0;
const listeners = new Set<() => void>();

export function notifyDataChanged() {
  version += 1;
  listeners.forEach((l) => l());
}

export function subscribeDataChanges(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useDataVersion() {
  return useSyncExternalStore(subscribeDataChanges, () => version);
}

/**
 * Runs `query` and re-runs it whenever data changes or `key` changes.
 * `key` must capture every input the query depends on.
 */
export function useQuery<T>(key: string, query: (db: SQLiteDatabase) => Promise<T>) {
  const db = useSQLiteContext();
  const dataVersion = useDataVersion();
  const [state, setState] = useState<{ data?: T; error?: Error }>({});

  useEffect(() => {
    let cancelled = false;
    query(db).then(
      (data) => !cancelled && setState({ data }),
      (e: unknown) =>
        !cancelled && setState({ error: e instanceof Error ? e : new Error(String(e)) })
    );
    return () => {
      cancelled = true;
    };
    // `query` is intentionally keyed by `key` so callers can pass inline closures.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, key, dataVersion]);

  return state;
}
