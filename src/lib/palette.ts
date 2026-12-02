import { useColorScheme } from 'react-native';

import type { Bucket, TxType } from '@/db/types';

/**
 * Raw color values for places that can't take a `className` (native @expo/ui
 * components, navigation options). Keep in sync with `@theme` in `global.css`.
 */
const palette = {
  light: {
    brand: '#7c3aed',
    /** Solid fill behind white text (buttons, switches). */
    brandFill: '#7c3aed',
    brandSoft: '#ede9fe',
    text: '#18181b',
    textMuted: '#71717a',
    background: '#f6f6f9',
    surface: '#ffffff',
    field: '#ffffff',
    grid: '#e4e4e7',
    switchOff: '#d4d4d8',
  },
  dark: {
    brand: '#a78bfa',
    brandFill: '#7c3aed',
    brandSoft: '#2b2047',
    text: '#f4f4f5',
    textMuted: '#a1a1aa',
    background: '#0c0b11',
    surface: '#17161e',
    field: '#24222d',
    grid: '#2e2b39',
    switchOff: '#3f3c4a',
  },
} as const;

export function usePalette() {
  return palette[useColorScheme() === 'dark' ? 'dark' : 'light'];
}

export const TYPE_COLOR: Record<TxType, string> = {
  income: '#16a34a',
  expense: '#e11d48',
  saving: '#2563eb',
};

/** Tailwind classes per transaction type. Written out in full so Tailwind can detect them. */
export const TYPE_CLASSES: Record<TxType, { text: string; bg: string; soft: string }> = {
  income: { text: 'text-income', bg: 'bg-income', soft: 'bg-income/10' },
  expense: { text: 'text-expense', bg: 'bg-expense', soft: 'bg-expense/10' },
  saving: { text: 'text-saving', bg: 'bg-saving', soft: 'bg-saving/10' },
};

export const TYPE_SIGN: Record<TxType, string> = { income: '+', expense: '−', saving: '→' };

export const BUCKET_COLOR: Record<Bucket, string> = {
  needs: '#d97706',
  wants: '#db2777',
  savings: '#2563eb',
};

export const BUCKET_CLASSES: Record<Bucket, { text: string; bg: string }> = {
  needs: { text: 'text-needs', bg: 'bg-needs' },
  wants: { text: 'text-wants', bg: 'bg-wants' },
  savings: { text: 'text-saving', bg: 'bg-saving' },
};
