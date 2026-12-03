import type { IconName } from '@/components/icon';
import type { TxType } from '@/db/types';

type Style = { icon: IconName; color: string };

/** Icon + tint per category name (custom categories fall back to a generic icon). */
const BY_NAME: Record<string, Style> = {
  food: { icon: 'restaurant', color: '#f97316' },
  groceries: { icon: 'shopping_cart', color: '#16a34a' },
  transport: { icon: 'directions_car', color: '#0891b2' },
  rent: { icon: 'home', color: '#4f46e5' },
  bills: { icon: 'receipt_long', color: '#d97706' },
  shopping: { icon: 'shopping_bag', color: '#db2777' },
  health: { icon: 'local_hospital', color: '#e11d48' },
  entertainment: { icon: 'movie', color: '#9333ea' },
  education: { icon: 'school', color: '#2563eb' },
  salary: { icon: 'payments', color: '#16a34a' },
  freelance: { icon: 'work', color: '#0d9488' },
  business: { icon: 'storefront', color: '#0891b2' },
  interest: { icon: 'percent', color: '#16a34a' },
  gifts: { icon: 'redeem', color: '#db2777' },
  'emergency fund': { icon: 'shield', color: '#2563eb' },
  investments: { icon: 'trending_up', color: '#2563eb' },
  'fixed deposit': { icon: 'account_balance', color: '#2563eb' },
  goal: { icon: 'flag', color: '#2563eb' },
};

const FALLBACK: Record<TxType, Style> = {
  expense: { icon: 'category', color: '#71717a' },
  income: { icon: 'account_balance_wallet', color: '#16a34a' },
  saving: { icon: 'savings', color: '#2563eb' },
};

export function categoryStyle(name: string, type: TxType): Style {
  return BY_NAME[name.trim().toLowerCase()] ?? FALLBACK[type];
}
