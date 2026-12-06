import type { SQLiteDatabase } from 'expo-sqlite';

import type { TxType } from './types';

const DEFAULT_CATEGORIES: Record<TxType, string[]> = {
  income: ['Salary', 'Freelance', 'Business', 'Interest', 'Gifts', 'Other'],
  expense: [
    'Food',
    'Groceries',
    'Transport',
    'Rent',
    'Bills',
    'Shopping',
    'Health',
    'Entertainment',
    'Education',
    'Other',
  ],
  saving: ['Emergency fund', 'Investments', 'Fixed deposit', 'Goal', 'Other'],
};

/** Default Needs/Wants split for spend categories (anything not listed is a Want). */
export const DEFAULT_NEEDS = ['Groceries', 'Transport', 'Rent', 'Bills', 'Health', 'Education'];

export const SCHEMA_VERSION = 9;

/** Runs once per app start via `SQLiteProvider.onInit`. Uses `PRAGMA user_version` for migrations. */
export async function migrateDbIfNeeded(db: SQLiteDatabase) {
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;
  if (version >= SCHEMA_VERSION) return;

  if (version === 0) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS categories (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          type TEXT NOT NULL CHECK (type IN ('income', 'expense', 'saving')),
          archived INTEGER NOT NULL DEFAULT 0,
          UNIQUE (name, type)
        );
        CREATE TABLE IF NOT EXISTS transactions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          type TEXT NOT NULL CHECK (type IN ('income', 'expense', 'saving')),
          category_id INTEGER NOT NULL REFERENCES categories(id),
          amount INTEGER NOT NULL CHECK (amount > 0),
          note TEXT NOT NULL DEFAULT '',
          date TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
          updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        );
        CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions (date DESC);
        CREATE INDEX IF NOT EXISTS idx_transactions_type ON transactions (type);
        CREATE TABLE IF NOT EXISTS settings (
          key TEXT PRIMARY KEY NOT NULL,
          value TEXT NOT NULL
        );
      `);
      await seedDefaultCategories(db);
      await db.execAsync('PRAGMA user_version = 1');
    });
    version = 1;
  }

  if (version === 1) {
    // Milestone 1: Needs/Wants buckets + payday budget plans.
    await db.withTransactionAsync(async () => {
      await db.execAsync(`
        ALTER TABLE categories ADD COLUMN bucket TEXT CHECK (bucket IN ('needs', 'wants', 'savings'));
        CREATE TABLE IF NOT EXISTS budget_plans (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          cycle_start TEXT NOT NULL UNIQUE,
          cycle_end TEXT NOT NULL,
          income INTEGER NOT NULL CHECK (income > 0),
          needs_pct INTEGER NOT NULL,
          wants_pct INTEGER NOT NULL,
          savings_pct INTEGER NOT NULL,
          income_tx_id INTEGER,
          savings_tx_id INTEGER,
          created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
          updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        );
      `);
      await applyDefaultBuckets(db);
      // People upgrading with data already in the app skip onboarding.
      await db.execAsync(`
        INSERT OR IGNORE INTO settings (key, value)
        SELECT 'onboarded', '1' WHERE EXISTS (SELECT 1 FROM transactions);
        PRAGMA user_version = 2;
      `);
    });
    version = 2;
  }

  if (version === 2) {
    // Milestone 2: nightly budget check-ins (also count toward the logging streak).
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS checkins (
        date TEXT PRIMARY KEY NOT NULL,
        on_budget INTEGER NOT NULL CHECK (on_budget IN (0, 1)),
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
      PRAGMA user_version = 3;
    `);
    version = 3;
  }

  if (version === 3) {
    // Milestone 3: recurring bills, savings goals.
    await db.withTransactionAsync(async () => {
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS bills (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          amount INTEGER NOT NULL CHECK (amount > 0),
          category_id INTEGER NOT NULL REFERENCES categories(id),
          due_day INTEGER NOT NULL CHECK (due_day BETWEEN 1 AND 31),
          active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        );
        CREATE TABLE IF NOT EXISTS bill_payments (
          bill_id INTEGER NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
          due_date TEXT NOT NULL,
          transaction_id INTEGER,
          paid_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
          PRIMARY KEY (bill_id, due_date)
        );
        CREATE TABLE IF NOT EXISTS goals (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          target INTEGER NOT NULL CHECK (target > 0),
          target_date TEXT,
          emoji TEXT NOT NULL DEFAULT '🎯',
          archived INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        );
        ALTER TABLE transactions ADD COLUMN goal_id INTEGER REFERENCES goals(id);
        CREATE INDEX IF NOT EXISTS idx_transactions_goal ON transactions (goal_id);
        PRAGMA user_version = 4;
      `);
    });
    version = 4;
  }

  if (version === 4) {
    // Investments: FDs, RDs, PPF, mutual funds… with interest growth.
    await db.withTransactionAsync(async () => {
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS investments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          kind TEXT NOT NULL,
          amount INTEGER NOT NULL CHECK (amount > 0),
          rate_bp INTEGER NOT NULL CHECK (rate_bp >= 0),
          compounding TEXT NOT NULL,
          start_date TEXT NOT NULL,
          maturity_date TEXT,
          current_value INTEGER,
          value_date TEXT,
          status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
          saving_tx_id INTEGER,
          payout_tx_id INTEGER,
          closed_at TEXT,
          created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        );
        CREATE TABLE IF NOT EXISTS investment_topups (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          investment_id INTEGER NOT NULL REFERENCES investments(id) ON DELETE CASCADE,
          date TEXT NOT NULL,
          amount INTEGER NOT NULL CHECK (amount > 0),
          transaction_id INTEGER,
          created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        );
        CREATE INDEX IF NOT EXISTS idx_topups_investment ON investment_topups (investment_id);
        PRAGMA user_version = 5;
      `);
    });
    version = 5;
  }

  if (version === 5) {
    // Renewed investments hand their money to the new one (not back to cash).
    await db.withTransactionAsync(async () => {
      await db.execAsync(`
        ALTER TABLE investments ADD COLUMN renewed INTEGER NOT NULL DEFAULT 0;
        PRAGMA user_version = 6;
      `);
    });
    version = 6;
  }

  if (version === 6) {
    // Savings pots: where saved money is kept (bank savings, cash at home, a wallet…).
    await db.withTransactionAsync(async () => {
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS pots (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          emoji TEXT NOT NULL DEFAULT '🏦',
          rate_bp INTEGER NOT NULL DEFAULT 0 CHECK (rate_bp >= 0),
          compounding TEXT NOT NULL DEFAULT 'quarterly',
          archived INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        );
        CREATE TABLE IF NOT EXISTS pot_moves (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          kind TEXT NOT NULL CHECK (kind IN ('withdraw', 'transfer', 'set')),
          pot_id INTEGER NOT NULL REFERENCES pots(id) ON DELETE CASCADE,
          to_pot_id INTEGER REFERENCES pots(id) ON DELETE CASCADE,
          amount INTEGER NOT NULL CHECK (amount >= 0),
          date TEXT NOT NULL,
          note TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        );
        CREATE INDEX IF NOT EXISTS idx_pot_moves_pot ON pot_moves (pot_id);
        ALTER TABLE transactions ADD COLUMN pot_id INTEGER;
        CREATE INDEX IF NOT EXISTS idx_transactions_pot ON transactions (pot_id);
        PRAGMA user_version = 7;
      `);
    });
    version = 7;
  }

  if (version === 7) {
    // Remember which pot withdrawal paid for an investment / top-up, so edits and removals stay in sync.
    await db.withTransactionAsync(async () => {
      await db.execAsync(`
        ALTER TABLE investments ADD COLUMN funding_move_id INTEGER;
        ALTER TABLE investment_topups ADD COLUMN funding_move_id INTEGER;
        PRAGMA user_version = 8;
      `);
    });
    version = 8;
  }

  if (version === 8) {
    // What you really got back when an investment was closed (null = the estimate was used).
    await db.withTransactionAsync(async () => {
      await db.execAsync(`
        ALTER TABLE investments ADD COLUMN received INTEGER;
        PRAGMA user_version = 9;
      `);
    });
    version = 9;
  }

  // Next migration: `if (version === 9) { ...; PRAGMA user_version = 10 }`
}

/** Fills in a bucket for any category that has none (new installs, upgrades, old backups). */
export async function applyDefaultBuckets(db: SQLiteDatabase) {
  const placeholders = DEFAULT_NEEDS.map(() => '?').join(', ');
  await db.runAsync(
    `UPDATE categories SET bucket = 'needs'
     WHERE bucket IS NULL AND type = 'expense' AND name IN (${placeholders})`,
    DEFAULT_NEEDS
  );
  await db.execAsync(`
    UPDATE categories SET bucket = 'wants' WHERE bucket IS NULL AND type = 'expense';
    UPDATE categories SET bucket = 'savings' WHERE bucket IS NULL AND type = 'saving';
  `);
}

export async function seedDefaultCategories(db: SQLiteDatabase) {
  for (const type of Object.keys(DEFAULT_CATEGORIES) as TxType[]) {
    for (const name of DEFAULT_CATEGORIES[type]) {
      await db.runAsync('INSERT OR IGNORE INTO categories (name, type) VALUES (?, ?)', name, type);
    }
  }
}
