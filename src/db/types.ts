import type { Compounding, InvestmentKind } from '@/domain/investments';

export const TX_TYPES = ['income', 'expense', 'saving'] as const;
export type TxType = (typeof TX_TYPES)[number];

export const TX_TYPE_LABEL: Record<TxType, string> = {
  income: 'Income',
  expense: 'Spend',
  saving: 'Savings',
};

export const BUCKETS = ['needs', 'wants', 'savings'] as const;
export type Bucket = (typeof BUCKETS)[number];

export const BUCKET_LABEL: Record<Bucket, string> = {
  needs: 'Needs',
  wants: 'Wants',
  savings: 'Savings',
};

export type Category = {
  id: number;
  name: string;
  type: TxType;
  archived: number;
  /** Needs/Wants for spend categories, Savings for saving categories, null for income. */
  bucket: Bucket | null;
};

/** One pay cycle's plan, created by Payday Mode. Percentages always total 100. */
export type BudgetPlan = {
  id: number;
  cycle_start: string;
  cycle_end: string;
  income: number;
  needs_pct: number;
  wants_pct: number;
  savings_pct: number;
  income_tx_id: number | null;
  savings_tx_id: number | null;
  created_at: string;
  updated_at: string;
};

export type Transaction = {
  id: number;
  type: TxType;
  category_id: number;
  /** Amount in minor units (paise / cents). Always positive. */
  amount: number;
  note: string;
  /** Local calendar day, `YYYY-MM-DD`. */
  date: string;
  created_at: string;
  updated_at: string;
  /** Savings goal this saving contributes to. */
  goal_id: number | null;
  /** Savings pot this saving is kept in. */
  pot_id: number | null;
};

export type Pot = {
  id: number;
  name: string;
  emoji: string;
  /** Optional interest in basis points (0 = none). */
  rate_bp: number;
  compounding: Compounding;
  archived: number;
  created_at: string;
};

export type PotMove = {
  id: number;
  kind: 'withdraw' | 'transfer' | 'set';
  pot_id: number;
  /** Destination pot for transfers. */
  to_pot_id: number | null;
  amount: number;
  date: string;
  note: string;
  created_at: string;
};

/** `pot_name`: the savings account a saving is kept in, or that a spend was paid from. */
export type TransactionWithCategory = Transaction & { category_name: string; pot_name: string | null };

export type TransactionInput = {
  type: TxType;
  category_id: number;
  amount: number;
  note: string;
  date: string;
  /** Only meaningful for savings. */
  goal_id?: number | null;
  /** Savings pot it's kept in (savings only). `undefined` leaves it unchanged on update. */
  pot_id?: number | null;
};

export type Totals = Record<TxType, number>;

export type Checkin = {
  date: string;
  on_budget: 0 | 1;
  note: string;
  created_at: string;
};

export type Bill = {
  id: number;
  name: string;
  amount: number;
  category_id: number;
  /** Day of month it's due (clamped to the month's last day). */
  due_day: number;
  active: 0 | 1;
  created_at: string;
};

export type BillPayment = {
  bill_id: number;
  /** The occurrence that was paid (`YYYY-MM-DD`). */
  due_date: string;
  transaction_id: number | null;
  paid_at: string;
};

export type Goal = {
  id: number;
  name: string;
  target: number;
  target_date: string | null;
  emoji: string;
  archived: 0 | 1;
  created_at: string;
};

export type Investment = {
  id: number;
  name: string;
  kind: InvestmentKind;
  /** Lump sum, or monthly instalment for RD/SIP. */
  amount: number;
  /** Interest / expected return in basis points (7.25% = 725). */
  rate_bp: number;
  compounding: Compounding;
  start_date: string;
  maturity_date: string | null;
  /** Market value you typed in (mutual funds, gold), as of `value_date`. */
  current_value: number | null;
  value_date: string | null;
  status: 'active' | 'closed';
  /** Savings transaction recorded when it was paid from your savings. */
  saving_tx_id: number | null;
  /** Income transaction for the interest, recorded when it was closed. */
  payout_tx_id: number | null;
  closed_at: string | null;
  /** Amount really received on close (null = closed at the estimate, or older data). */
  received: number | null;
  /** 1 when it was renewed into a new investment (its money lives on there). */
  renewed: number;
  /** Pot withdrawal that paid for it, if it came out of a savings pot. */
  funding_move_id: number | null;
  created_at: string;
};

/** Extra money added to an investment later (PPF deposit, extra MF purchase…). */
export type InvestmentTopUp = {
  id: number;
  investment_id: number;
  date: string;
  amount: number;
  transaction_id: number | null;
  /** Pot withdrawal that paid for this top-up, if any. */
  funding_move_id: number | null;
  created_at: string;
};
