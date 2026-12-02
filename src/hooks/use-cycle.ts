import { DEFAULT_PAYDAY_DAY, getPaydayDay } from '@/db/plan-repo';
import { useQuery } from '@/db/store';
import { cycleFor, shiftCycle } from '@/domain/budget';

export function usePaydayDay() {
  const { data } = useQuery('setting:paydayDay', getPaydayDay);
  return data ?? DEFAULT_PAYDAY_DAY;
}

/** The pay cycle `offset` cycles from today's (0 = current, −1 = previous). */
export function useCycle(offset = 0) {
  const paydayDay = usePaydayDay();
  const current = cycleFor(new Date(), paydayDay);
  return { cycle: shiftCycle(current, offset, paydayDay), paydayDay, isCurrent: offset === 0 };
}
