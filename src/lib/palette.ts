import { useColorScheme } from 'react-native';

import type { Bucket, TxType } from '@/db/types';

/**
 * Raw color values for places that can't take a `className` (native @expo/ui
 * components, navigation options). Keep in sync with `@theme` in `global.css`.
 */
const palette = {
  light: {
    brand: '#4f46e5',
    /** Solid fill behind white text (buttons, switches). */
    brandFill: '#4f46e5',
    brandSoft: '#e0e7ff',
    text: '#0f172a',
    textMuted: '#64748b',
    background: '#f1f5f9',
    surface: '#ffffff',
    field: '#ffffff',
    grid: '#e2e8f0',
    switchOff: '#cbd5e1',
  },
  dark: {
    brand: '#818cf8',
    brandFill: '#4f46e5',
    brandSoft: '#1e1b4b',
    text: '#f1f5f9',
    textMuted: '#94a3b8',
    background: '#090b10',
    surface: '#121621',
    field: '#1c2233',
    grid: '#262e42',
    switchOff: '#333d54',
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
