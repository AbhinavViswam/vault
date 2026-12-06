import { router } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Text, View } from 'react-native';

import { listPots } from '@/db/pots-repo';
import { useQuery } from '@/db/store';

import { Chip } from './chip';

/** "+ New account" from a picker: pot-edit hands the new id back here, and the picker selects it. */
let createdFromPicker: number | null = null;
export function returnCreatedPot(id: number) {
  createdFromPicker = id;
}

/**
 * Choose a savings account (optional). Savings: "Kept in". Spends: "Paid from" — where
 * "My spending money" (null) is the normal case.
 */
export function PotPicker({
  value,
  onChange,
  mode = 'saving',
}: {
  value: number | null;
  onChange: (id: number | null) => void;
  mode?: 'saving' | 'expense';
}) {
  const { data: pots } = useQuery('pots', (db) => listPots(db));
  const waiting = useRef(false);
  useEffect(() => {
    if (!waiting.current || createdFromPicker === null || !pots?.some((p) => p.id === createdFromPicker)) return;
    onChange(createdFromPicker);
    createdFromPicker = null;
    waiting.current = false;
  }, [pots, onChange]);
  if (!pots) return null;
  return (
    <View className="gap-2">
      <Text className="text-sm font-semibold uppercase tracking-wide text-muted">
        {mode === 'expense' ? 'Paid from' : 'Kept in'}
      </Text>
      <View className="flex-row flex-wrap gap-2">
        <Chip
          label={mode === 'expense' ? 'My spending money' : 'Not set'}
          selected={value === null}
          onPress={() => onChange(null)}
        />
        {pots.map((p) => (
          <Chip key={p.id} label={`${p.emoji} ${p.name}`} selected={value === p.id} onPress={() => onChange(p.id)} />
        ))}
        {mode === 'saving' && (
          <Chip
            label="+ New account"
            selected={false}
            onPress={() => {
              waiting.current = true;
              createdFromPicker = null;
              router.push({ pathname: '/pot-edit', params: { pick: '1' } });
            }}
          />
        )}
      </View>
    </View>
  );
}
