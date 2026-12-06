/**
 * Investment growth maths (FD, RD, PPF, SIP, …). Pure and unit-tested.
 * Money is integer minor units (paise); rates are basis points (7.25% = 725).
 */

export const INVESTMENT_KINDS = ['fd', 'rd', 'ppf', 'savings', 'mf', 'sip', 'gold', 'other'] as const;
export type InvestmentKind = (typeof INVESTMENT_KINDS)[number];

export const COMPOUNDINGS = ['daily', 'monthly', 'quarterly', 'half_yearly', 'yearly', 'simple'] as const;
export type Compounding = (typeof COMPOUNDINGS)[number];

export const COMPOUNDING_LABEL: Record<Compounding, string> = {
  daily: 'Daily',
  monthly: 'Monthly',
  quarterly: 'Every 3 months',
  half_yearly: 'Every 6 months',
  yearly: 'Yearly',
  simple: 'Simple interest',
};

const PERIODS_PER_YEAR: Record<Compounding, number> = {
  daily: 365,
  monthly: 12,
  quarterly: 4,
  half_yearly: 2,
  yearly: 1,
  simple: 0,
};

export type KindInfo = {
  label: string;
  emoji: string;
  /** Paid every month (RD, SIP) — `amount` is the monthly instalment. */
  recurring: boolean;
  defaultRate: number;
  compounding: Compounding;
  /** 'required' = has a fixed term (FD/RD); 'optional' = may have one; 'none' = open-ended. */
  maturity: 'required' | 'optional' | 'none';
  /** Default term in months when there is one. */
  defaultMonths: number | null;
  /** Market-linked: the rate is only an expected return. */
  estimate: boolean;
  /** You can add more money later. */
  topUps: boolean;
};

export const KIND_INFO: Record<InvestmentKind, KindInfo> = {
  fd: { label: 'Fixed Deposit', emoji: '🏦', recurring: false, defaultRate: 7, compounding: 'quarterly', maturity: 'required', defaultMonths: 12, estimate: false, topUps: false },
  rd: { label: 'Recurring Deposit', emoji: '🔁', recurring: true, defaultRate: 6.8, compounding: 'quarterly', maturity: 'required', defaultMonths: 12, estimate: false, topUps: false },
  ppf: { label: 'PPF', emoji: '🏛️', recurring: false, defaultRate: 7.1, compounding: 'yearly', maturity: 'optional', defaultMonths: 180, estimate: false, topUps: true },
  savings: { label: 'Savings account', emoji: '💰', recurring: false, defaultRate: 3, compounding: 'quarterly', maturity: 'none', defaultMonths: null, estimate: false, topUps: true },
  mf: { label: 'Mutual fund', emoji: '📈', recurring: false, defaultRate: 12, compounding: 'yearly', maturity: 'none', defaultMonths: null, estimate: true, topUps: true },
  sip: { label: 'SIP', emoji: '📆', recurring: true, defaultRate: 12, compounding: 'yearly', maturity: 'optional', defaultMonths: null, estimate: true, topUps: true },
  gold: { label: 'Gold', emoji: '🪙', recurring: false, defaultRate: 8, compounding: 'yearly', maturity: 'none', defaultMonths: null, estimate: true, topUps: true },
  other: { label: 'Other', emoji: '💼', recurring: false, defaultRate: 7, compounding: 'yearly', maturity: 'optional', defaultMonths: null, estimate: false, topUps: true },
};

/** The parts of an investment the maths needs. */
export type InvestmentTerms = {
  kind: InvestmentKind;
  /** Lump sum at start, or monthly instalment for RD/SIP. */
  amount: number;
  rate_bp: number;
  compounding: Compounding;
  start_date: string;
  maturity_date: string | null;
  /** Value you typed in yourself (mutual funds, gold), as of `value_date`. */
  current_value: number | null;
  value_date: string | null;
};

export type Flow = { date: string; amount: number };

// ── Dates ──────────────────────────────────────────────────────────

function parts(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  return { y, m, d };
}
const pad = (n: number) => String(n).padStart(2, '0');

/** Adds months, clamping to the month's last day (31 Jan + 1 month = 28/29 Feb). */
export function addMonthsISO(iso: string, months: number) {
  const { y, m, d } = parts(iso);
  const first = new Date(y, m - 1 + months, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return `${first.getFullYear()}-${pad(first.getMonth() + 1)}-${pad(Math.min(d, last))}`;
}

export function daysBetweenISO(from: string, to: string) {
  const a = parts(from);
  const b = parts(to);
  return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86_400_000);
}

/** Whole months from `from` to `to` (0 if `to` is earlier). */
export function monthsBetween(from: string, to: string) {
  if (to <= from) return 0;
  const a = parts(from);
  const b = parts(to);
  let months = (b.y - a.y) * 12 + (b.m - a.m);
  if (addMonthsISO(from, months) > to) months--;
  return Math.max(0, months);
}

/** Years between two dates: whole months / 12 plus leftover days / 365 (so 1 Dec → 1 Dec is exactly 1). */
export function yearsBetween(from: string, to: string) {
  if (to <= from) return 0;
  const months = monthsBetween(from, to);
  return months / 12 + daysBetweenISO(addMonthsISO(from, months), to) / 365;
}

// ── Growth ─────────────────────────────────────────────────────────

/** How much 1 grows to between two dates. */
export function growthFactor(rateBp: number, compounding: Compounding, from: string, to: string) {
  const t = yearsBetween(from, to);
  const r = rateBp / 10_000;
  if (t <= 0 || r <= 0) return 1;
  const n = PERIODS_PER_YEAR[compounding];
  return n === 0 ? 1 + r * t : Math.pow(1 + r / n, n * t);
}

/** Every payment into the investment up to `asOf` (and before maturity), oldest first. */
export function flowsUntil(inv: InvestmentTerms, topUps: Flow[], asOf: string): Flow[] {
  const flows: Flow[] = [];
  const end = inv.maturity_date;
  if (KIND_INFO[inv.kind].recurring) {
    for (let k = 0; ; k++) {
      const date = addMonthsISO(inv.start_date, k);
      if (date > asOf || (end && date >= end)) break;
      flows.push({ date, amount: inv.amount });
    }
  } else if (inv.start_date <= asOf) {
    flows.push({ date: inv.start_date, amount: inv.amount });
  }
  for (const f of topUps) if (f.date <= asOf && (!end || f.date < end)) flows.push(f);
  return flows.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * RD/SIP instalments that came out of spending money: each one dated from the day it was added to
 * Vault (`addedOn`) up to `until` (today, or the close date). Earlier ones were paid before Vault
 * knew about them — like "Already invested". 0 for lump-sum kinds (they use the funding picker).
 */
export function instalmentsFromHand(inv: InvestmentTerms, addedOn: string, until: string) {
  if (!KIND_INFO[inv.kind].recurring) return 0;
  return flowsUntil(inv, [], until)
    .filter((f) => f.date >= addedOn)
    .reduce((sum, f) => sum + f.amount, 0);
}

/** Money put in and what it's worth on `asOf`. Growth stops at maturity. */
export function valueAt(inv: InvestmentTerms, topUps: Flow[], asOf: string) {
  const flows = flowsUntil(inv, topUps, asOf);
  const invested = flows.reduce((s, f) => s + f.amount, 0);
  const until = inv.maturity_date && inv.maturity_date < asOf ? inv.maturity_date : asOf;
  const grow = (amount: number, from: string) =>
    amount * growthFactor(inv.rate_bp, inv.compounding, from, until);

  let value = 0;
  if (inv.current_value !== null && inv.value_date && inv.value_date <= asOf) {
    // Start from the value you entered, then add what was paid in after it.
    value = grow(inv.current_value, inv.value_date);
    for (const f of flows) if (f.date > inv.value_date) value += grow(f.amount, f.date);
  } else {
    for (const f of flows) value += grow(f.amount, f.date);
  }
  return { invested, value: Math.round(value) };
}

export type InvestmentSummary = {
  invested: number;
  value: number;
  /** Value − invested (can be negative for a manually entered market value). */
  gain: number;
  maturityValue: number | null;
  /** Total paid in by maturity (differs from `invested` for RD/SIP). */
  investedAtMaturity: number | null;
  daysToMaturity: number | null;
  /** % of the term that has passed (0–100), when there is a maturity date. */
  progress: number | null;
  matured: boolean;
};

export function summarize(inv: InvestmentTerms, topUps: Flow[], today: string): InvestmentSummary {
  const now = valueAt(inv, topUps, today);
  const m = inv.maturity_date;
  const atMaturity = m ? valueAt(inv, topUps, m) : null;
  const term = m ? daysBetweenISO(inv.start_date, m) : 0;
  return {
    invested: now.invested,
    value: now.value,
    gain: now.value - now.invested,
    maturityValue: atMaturity?.value ?? null,
    investedAtMaturity: atMaturity?.invested ?? null,
    daysToMaturity: m ? daysBetweenISO(today, m) : null,
    progress: m && term > 0 ? Math.min(100, Math.max(0, Math.round((daysBetweenISO(inv.start_date, today) / term) * 100))) : null,
    matured: !!m && today >= m,
  };
}

/** "1 year", "6 months", "2 years 3 months". */
export function formatTerm(months: number) {
  const y = Math.floor(months / 12);
  const mo = months % 12;
  const part = (n: number, w: string) => (n ? `${n} ${w}${n === 1 ? '' : 's'}` : '');
  return [part(y, 'year'), part(mo, 'month')].filter(Boolean).join(' ') || '0 months';
}

/** "7.25" ↔ 725 basis points. */
export function parseRate(text: string): number | null {
  const cleaned = text.replace(/[%\s]/g, '');
  if (!/^\d{1,2}(\.\d{0,2})?$/.test(cleaned)) return null;
  return Math.round(Number(cleaned) * 100);
}

export function formatRate(bp: number) {
  return `${(bp / 100).toFixed(2).replace(/\.?0+$/, '')}%`;
}
