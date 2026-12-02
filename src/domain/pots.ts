/**
 * Savings pots: where saved money is kept (a bank savings account, cash at home, a wallet…).
 * Pure and unit-tested.
 *
 * A pot's balance comes from what was logged into and out of it, can earn optional
 * interest, and can be corrected to the real balance at any time ("set").
 */
import { growthFactor, type Compounding } from './investments';

export type PotMoveKind = 'withdraw' | 'transfer' | 'set';

/** Everything that changes a pot's balance, from the pot's point of view. */
type FlowBase = {
  date: string;
  amount: number;
  /** When it was entered (ISO timestamp) — orders moves made on the same day. */
  seq?: string;
};
export type PotFlow =
  | (FlowBase & { kind: 'deposit' })
  | (FlowBase & { kind: 'withdraw' })
  | (FlowBase & { kind: 'transfer-in' })
  | (FlowBase & { kind: 'transfer-out' })
  /** "My real balance is X on this date." */
  | (FlowBase & { kind: 'set' });

export type PotTerms = { rate_bp: number; compounding: Compounding };

export type PotSummary = {
  balance: number;
  /** Interest (estimated) since the last correction. */
  interest: number;
  /** Net amount you moved in: deposits + transfers in − withdrawals − transfers out (since the last correction, plus that corrected balance). */
  principal: number;
};

const signed = (f: PotFlow) =>
  f.kind === 'deposit' || f.kind === 'transfer-in' ? f.amount : f.kind === 'set' ? 0 : -f.amount;

/**
 * Balance on `asOf`. Starts from the latest correction (if any) on or before `asOf`;
 * every later flow then grows at the pot's interest rate from its own date.
 */
export function potSummary(terms: PotTerms, flows: PotFlow[], asOf: string): PotSummary {
  const upTo = flows.filter((f) => f.date <= asOf);
  // Latest correction wins. Same day: in the order they were entered (a deposit made after
  // a correction counts); without timestamps, the correction goes last.
  const ordered = [...upTo].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      (a.seq && b.seq ? a.seq.localeCompare(b.seq) : Number(a.kind === 'set') - Number(b.kind === 'set'))
  );
  let anchorIdx = -1;
  ordered.forEach((f, i) => {
    if (f.kind === 'set') anchorIdx = i;
  });

  const grow = (amount: number, from: string) => amount * growthFactor(terms.rate_bp, terms.compounding, from, asOf);
  let balance = 0;
  let principal = 0;
  if (anchorIdx >= 0) {
    const a = ordered[anchorIdx];
    balance += grow(a.amount, a.date);
    principal += a.amount;
  }
  for (const f of ordered.slice(anchorIdx + 1)) {
    balance += grow(signed(f), f.date);
    principal += signed(f);
  }
  const rounded = Math.round(balance);
  return { balance: rounded, interest: rounded - principal, principal };
}

/**
 * How much the pots add to "Savings" on top of plain logged savings:
 * interest + corrections. (Deposits are already in the savings total; withdrawals are
 * taken out separately; transfers cancel out.)
 */
export function potExtra(summary: PotSummary, flows: PotFlow[], asOf: string) {
  const logged = flows.filter((f) => f.date <= asOf).reduce((t, f) => t + signed(f), 0);
  return summary.balance - logged;
}
