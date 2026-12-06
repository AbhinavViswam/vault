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

/** Screens listening for "show fresh numbers" (data changes *and* plain refreshes). */
const viewListeners = new Set<() => void>();

/**
 * Re-runs every query without signalling a data change (no Drive upload, no alerts) —
 * for when *time* moved on: back to the app, or a new day started. Interest, budgets and
 * "days left" are all worked out for today, so they just need recalculating.
 */
export function refreshViews() {
  version += 1;
  viewListeners.forEach((l) => l());
}

function subscribeViews(listener: () => void) {
  listeners.add(listener);
  viewListeners.add(listener);
  return () => {
    listeners.delete(listener);
    viewListeners.delete(listener);
  };
}

export function useDataVersion() {
  return useSyncExternalStore(subscribeViews, () => version);
}

/**
 * Runs `query` and re-runs it whenever data changes or `key` changes.
 * `key` must capture every input the query depends on.
 * `stale` is true while `data` still belongs to a previous `key` (e.g. last month, before the
 * new month has loaded) — screens dim it instead of showing it as current.
 */
export function useQuery<T>(key: string, query: (db: SQLiteDatabase) => Promise<T>) {
  const db = useSQLiteContext();
  const dataVersion = useDataVersion();
  const [state, setState] = useState<{ data?: T; error?: Error; key?: string }>({});

  useEffect(() => {
    let cancelled = false;
    query(db).then(
      (data) => !cancelled && setState({ data, key }),
      (e: unknown) =>
        !cancelled && setState({ error: e instanceof Error ? e : new Error(String(e)), key })
    );
    return () => {
      cancelled = true;
    };
    // `query` is intentionally keyed by `key` so callers can pass inline closures.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, key, dataVersion]);

  return { data: state.data, error: state.error, stale: state.key !== undefined && state.key !== key };
}
