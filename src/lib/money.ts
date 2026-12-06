export const CURRENCIES = [
  { code: 'INR', label: 'Indian Rupee (₹)' },
  { code: 'USD', label: 'US Dollar ($)' },
  { code: 'EUR', label: 'Euro (€)' },
  { code: 'GBP', label: 'British Pound (£)' },
  { code: 'AED', label: 'UAE Dirham' },
  { code: 'SAR', label: 'Saudi Riyal' },
] as const;

export const DEFAULT_CURRENCY = 'INR';

const formatters = new Map<string, Intl.NumberFormat>();

function formatter(currency: string, decimals: boolean) {
  const key = `${currency}:${decimals}`;
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      minimumFractionDigits: decimals ? 2 : 0,
      maximumFractionDigits: decimals ? 2 : 0,
    });
    formatters.set(key, f);
  }
  return f;
}

/** Formats minor units (paise) as currency; whole amounts drop the ".00" (₹25,000 not ₹25,000.00). */
export function formatMoney(minor: number, currency: string) {
  return formatter(currency, minor % 100 !== 0).format(minor / 100);
}

/** Largest amount accepted (₹1,000 crore / 10 billion) — far above any real entry, safely inside JS/SQLite integers. */
export const MAX_MINOR = 1_000_000_000_000;

/**
 * Parses user input like "1,250.5" into minor units (125050).
 * Returns `null` for empty, invalid, zero, negative or absurdly large input.
 */
export function parseMoney(input: string): number | null {
  const cleaned = input.replace(/[,\s]/g, '');
  if (!/^\d+(\.\d{0,2})?$/.test(cleaned)) return null;
  const minor = Math.round(Number(cleaned) * 100);
  return minor > 0 && minor <= MAX_MINOR ? minor : null;
}

/** "0", "0.00", "00" … — a deliberate zero (e.g. "this account is empty now"). */
export function isZeroInput(input: string) {
  return /^0+([.,]0*)?$/.test(input.replace(/\s/g, ''));
}

/** Minor units → plain editable string ("1250.5"). */
export function minorToInput(minor: number) {
  return String(minor / 100);
}

/**
 * Short form for cards and charts: ₹950, ₹25.8K, ₹1.2L, ₹3.4Cr (INR) or $25.8K, $1.2M.
 * Use `formatMoney` on detail screens.
 */
export function formatCompact(minor: number, currency: string) {
  const value = Math.abs(minor) / 100;
  const sign = minor < 0 ? '−' : '';
  const symbol = formatter(currency, false).format(0).replace(/[\d\s., ]/g, '');
  const steps =
    currency === 'INR'
      ? [
          { at: 1e7, suffix: 'Cr' },
          { at: 1e5, suffix: 'L' },
          { at: 1e3, suffix: 'K' },
        ]
      : [
          { at: 1e9, suffix: 'B' },
          { at: 1e6, suffix: 'M' },
          { at: 1e3, suffix: 'K' },
        ];
  for (const { at, suffix } of steps) {
    if (value >= at) {
      const n = value / at;
      const text = (n >= 100 ? Math.round(n) : Math.round(n * 10) / 10).toString();
      return `${sign}${symbol}${text}${suffix}`;
    }
  }
  return `${sign}${formatter(currency, false).format(Math.round(value))}`;
}
