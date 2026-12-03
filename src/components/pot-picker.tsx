import { router } from 'expo-router';
import { Text, View } from 'react-native';

import { listPots } from '@/db/pots-repo';
import { useQuery } from '@/db/store';

import { Chip } from './chip';

/** "Kept in" — choose which savings pot a saving goes into (optional). */
export function PotPicker({ value, onChange }: { value: number | null; onChange: (id: number | null) => void }) {
  const { data: pots } = useQuery('pots', (db) => listPots(db));
  if (!pots) return null;
  return (
    <View className="gap-2">
      <Text className="text-sm font-semibold uppercase tracking-wide text-muted">Kept in</Text>
      <View className="flex-row flex-wrap gap-2">
        <Chip label="Not set" selected={value === null} onPress={() => onChange(null)} />
        {pots.map((p) => (
          <Chip key={p.id} label={`${p.emoji} ${p.name}`} selected={value === p.id} onPress={() => onChange(p.id)} />
        ))}
        <Chip label="+ New account" selected={false} onPress={() => router.push('/pot-edit')} />
      </View>
    </View>
  );
}
