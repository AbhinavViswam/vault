import { Text, View } from 'react-native';

import type { Funding } from '@/db/investments-repo';
import { listPots } from '@/db/pots-repo';
import { useQuery } from '@/db/store';
import { payWords } from '@/domain/pay';
import { usePaySchedule } from '@/hooks/use-cycle';

import { Chip } from './chip';

const HINT = {
  none: 'Nothing else changes — use this for money you invested before you started Vault.',
  month: (period: string) => `Comes out of your spending money and counts as savings this ${period}.`,
  pot: 'Taken out of that account — its balance goes down.',
};

/** Where an investment's money came from, so Total money never counts it twice. */
export function FundingPicker({
  value,
  onChange,
  allowNone = true,
}: {
  value: Funding;
  onChange: (f: Funding) => void;
  /** Offer "Already invested" (for new investments, not top-ups). */
  allowNone?: boolean;
}) {
  const { data: pots } = useQuery('pots', (db) => listPots(db));
  const period = payWords(usePaySchedule().frequency).period; // "week" for weekly pay
  return (
    <View className="gap-2">
      <Text className="text-sm font-semibold uppercase tracking-wide text-muted">Where did the money come from?</Text>
      <View className="flex-row flex-wrap gap-2">
        {allowNone && <Chip label="Already invested" selected={value === null} onPress={() => onChange(null)} />}
        <Chip label={`This ${period}’s money`} selected={value === 'month'} onPress={() => onChange('month')} />
        {pots?.map((p) => (
          <Chip key={p.id} label={`${p.emoji} ${p.name}`} selected={value === p.id} onPress={() => onChange(p.id)} />
        ))}
      </View>
      <Text className="text-xs leading-5 text-muted">
        {value === null ? HINT.none : value === 'month' ? HINT.month(period) : HINT.pot}
      </Text>
    </View>
  );
}
