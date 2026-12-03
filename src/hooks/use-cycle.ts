import { DEFAULT_PAYDAY_DAY, getPaySchedule } from '@/db/plan-repo';
import { useQuery } from '@/db/store';
import { periodFor, shiftPeriod, type PaySchedule } from '@/domain/pay';

const DEFAULT_SCHEDULE: PaySchedule = { frequency: 'monthly', paydayDay: DEFAULT_PAYDAY_DAY, weekday: 5 };

/** How the user gets paid (frequency, payday, weekday). */
export function usePaySchedule() {
  const { data } = useQuery('setting:paySchedule', getPaySchedule);
  return data ?? DEFAULT_SCHEDULE;
}

export function usePaydayDay() {
  return usePaySchedule().paydayDay;
}

/** The budget period `offset` periods from today's (0 = current, −1 = previous). */
export function useCycle(offset = 0) {
  const schedule = usePaySchedule();
  const current = periodFor(new Date(), schedule);
  return {
    cycle: shiftPeriod(current, offset, schedule),
    schedule,
    paydayDay: schedule.paydayDay,
    isCurrent: offset === 0,
  };
}
