/**
 * "Total money": where every rupee you've logged is sitting right now. Pure and unit-tested.
 *
 *   In hand     = money you already had + income − spending − savings
 *                 + withdrawals from savings pots
 *                 + principal of closed investments that wasn't paid from savings
 *                 − RD/SIP instalments paid automatically from spending money
 *                 − losses on closed investments (got back less than was put in)
 *   Savings     = everything put in Savings − the part now sitting inside investments
 *                 − withdrawals + pot interest/corrections
 *   Investments = today's value of active investments
 */

export type NetWorthInvestment = {
  status: 'active' | 'closed';
  /** Renewed into a new investment: its money lives on there. */
  renewed: boolean;
  /** Principal: lump sum + top-ups. */
  invested: number;
  /** The part of `invested` that was recorded as a Savings entry. */
  fromSavings: number;
  /** Today's value (only meaningful while active). */
  value: number;
  /**
   * RD/SIP instalments that came straight out of spending money (each on its date, from the day it
   * was added to Vault until it closed). They leave In hand; a close returns them with the principal.
   */
  fromHand?: number;
  /** Closed for less than was put in: the shortfall never came back (not a spend). */
  loss?: number;
};

export type NetWorthInput = {
  opening: number;
  totals: { income: number; expense: number; saving: number };
  investments: NetWorthInvestment[];
  /** Savings pots: money taken back out to spend, and interest/corrections on top of what was logged. */
  pots?: { withdrawals: number; extra: number };
};

export type NetWorth = {
  inHand: number;
  savings: number;
  investments: number;
  total: number;
  /** Before the opening balance — used to set it from a real bank balance. */
  inHandFromLogs: number;
};

export function netWorth({ opening, totals, investments, pots = { withdrawals: 0, extra: 0 } }: NetWorthInput): NetWorth {
  let lockedSavings = 0; // savings money currently inside investments
  let returnedToHand = 0; // closed investments paid outside savings come back as cash
  let invValue = 0;
  let paidFromHand = 0;
  for (const i of investments) {
    paidFromHand += i.fromHand ?? 0;
    const stillInvested = i.status === 'active' || i.renewed;
    if (stillInvested) lockedSavings += i.fromSavings;
    if (i.status === 'active') invValue += i.value;
    if (i.status === 'closed' && !i.renewed) returnedToHand += Math.max(0, i.invested - i.fromSavings) - (i.loss ?? 0);
  }
  const inHandFromLogs = totals.income - totals.expense - totals.saving + returnedToHand + pots.withdrawals - paidFromHand;
  const inHand = opening + inHandFromLogs;
  const savings = Math.max(0, totals.saving - lockedSavings - pots.withdrawals + pots.extra);
  return { inHand, savings, investments: invValue, total: inHand + savings + invValue, inHandFromLogs };
}

/** Opening balance that makes "In hand" equal what's really in the bank/wallet now. */
export function openingFor(actualInHand: number, inHandFromLogs: number) {
  return actualInHand - inHandFromLogs;
}
