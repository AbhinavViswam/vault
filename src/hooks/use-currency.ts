import { getSetting } from '@/db/repo';
import { useQuery } from '@/db/store';
import { DEFAULT_CURRENCY } from '@/lib/money';

export function useCurrency() {
  const { data } = useQuery('setting:currency', (db) => getSetting(db, 'currency'));
  return data ?? DEFAULT_CURRENCY;
}
