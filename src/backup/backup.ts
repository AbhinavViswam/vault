import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { SQLiteDatabase } from 'expo-sqlite';

import { applyDefaultBuckets, SCHEMA_VERSION } from '@/db/schema';
import {
  TX_TYPES,
  type Bill,
  type BillPayment,
  type BudgetPlan,
  type Category,
  type Checkin,
  type Goal,
  type Investment,
  type InvestmentTopUp,
  type Pot,
  type PotMove,
  type Transaction,
} from '@/db/types';
import { toISODate } from '@/lib/dates';

/** Settings with this prefix are device-local bookkeeping (sync state) and never leave the device. */
export const LOCAL_ONLY_PREFIX = 'sync.';
/** Per-phone state (e.g. which notifications were already sent) — never backed up or restored. */
export const DEVICE_PREFIX = 'device.';
const isLocalOnly = (key: string) => key.startsWith(LOCAL_ONLY_PREFIX) || key.startsWith(DEVICE_PREFIX);

/**
 * Portable snapshot of everything in the vault. JSON (not the raw .db file) so it
 * survives schema migrations and can later be merged by a cloud sync provider.
 */
export type VaultBackup = {
  app: 'vault';
  /** 1 = phase 1 (no buckets/plans). 2 = adds category buckets + budget plans. */
  format: 1 | 2;
  schemaVersion: number;
  exportedAt: string;
  categories: Category[];
  transactions: Transaction[];
  settings: { key: string; value: string }[];
  budgetPlans?: BudgetPlan[];
  checkins?: Checkin[];
  bills?: Bill[];
  billPayments?: BillPayment[];
  goals?: Goal[];
  investments?: Investment[];
  investmentTopUps?: InvestmentTopUp[];
  pots?: Pot[];
  potMoves?: PotMove[];
};

const SUPPORTED_FORMATS = [1, 2];

export async function createBackup(db: SQLiteDatabase): Promise<VaultBackup> {
  const [categories, transactions, settings, budgetPlans, checkins, bills, billPayments, goals, investments, investmentTopUps, pots, potMoves] =
    await Promise.all([
    db.getAllAsync<Category>('SELECT * FROM categories ORDER BY id'),
    db.getAllAsync<Transaction>('SELECT * FROM transactions ORDER BY id'),
    db.getAllAsync<{ key: string; value: string }>(
      `SELECT key, value FROM settings WHERE key NOT LIKE '${LOCAL_ONLY_PREFIX}%' AND key NOT LIKE '${DEVICE_PREFIX}%' ORDER BY key`
    ),
    db.getAllAsync<BudgetPlan>('SELECT * FROM budget_plans ORDER BY id'),
    db.getAllAsync<Checkin>('SELECT * FROM checkins ORDER BY date'),
    db.getAllAsync<Bill>('SELECT * FROM bills ORDER BY id'),
    db.getAllAsync<BillPayment>('SELECT * FROM bill_payments ORDER BY bill_id, due_date'),
    db.getAllAsync<Goal>('SELECT * FROM goals ORDER BY id'),
    db.getAllAsync<Investment>('SELECT * FROM investments ORDER BY id'),
    db.getAllAsync<InvestmentTopUp>('SELECT * FROM investment_topups ORDER BY id'),
    db.getAllAsync<Pot>('SELECT * FROM pots ORDER BY id'),
    db.getAllAsync<PotMove>('SELECT * FROM pot_moves ORDER BY id'),
  ]);
  return {
    app: 'vault',
    format: 2,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    categories,
    transactions,
    settings,
    budgetPlans,
    checkins,
    bills,
    billPayments,
    goals,
    investments,
    investmentTopUps,
    pots,
    potMoves,
  };
}

/** Writes a backup file and opens the share sheet (Save to Drive, Files, email, …). */
/**
 * Removes backup copies Vault wrote to its cache for sharing. Not right after sharing — the app you
 * shared to may still be reading it — but before the next export and on each app start.
 */
export function clearExportCopies() {
  try {
    for (const item of new Directory(Paths.cache).list()) {
      if (item instanceof File && /^vault-(backup|rescue)-.*\.json$/.test(item.name)) item.delete();
    }
  } catch {
    // Nothing to clean, or the cache isn't readable — not important.
  }
}

export async function exportBackup(db: SQLiteDatabase) {
  clearExportCopies();
  const backup = await createBackup(db);
  const file = new File(Paths.cache, `vault-backup-${toISODate(new Date())}.json`);
  file.create({ overwrite: true });
  file.write(JSON.stringify(backup));

  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Sharing is not available on this device.');
  }
  await Sharing.shareAsync(file.uri, {
    dialogTitle: 'Save Vault backup',
    mimeType: 'application/json',
  });
  return backup;
}

export function assertBackup(value: unknown): asserts value is VaultBackup {
  const v = value as Partial<VaultBackup> | null;
  if (!v || v.app !== 'vault' || !SUPPORTED_FORMATS.includes(v.format as number)) {
    throw new Error('This file is not a Vault backup.');
  }
  // Made by a newer Vault: restoring here would silently drop what this version doesn't know, and the
  // next auto-sync could upload the reduced copy over the good one. Refuse — nothing is changed.
  if (typeof v.schemaVersion === 'number' && v.schemaVersion > SCHEMA_VERSION) {
    throw new Error('This backup is from a newer version of Vault. Update the app first, then restore.');
  }
  if (!Array.isArray(v.categories) || !Array.isArray(v.transactions) || !Array.isArray(v.settings)) {
    throw new Error('Backup file is incomplete.');
  }
  if (
    (v.budgetPlans !== undefined && !Array.isArray(v.budgetPlans)) ||
    (v.checkins !== undefined && !Array.isArray(v.checkins)) ||
    [v.bills, v.billPayments, v.goals, v.investments, v.investmentTopUps, v.pots, v.potMoves].some((x) => x !== undefined && !Array.isArray(x))
  ) {
    throw new Error('Backup file is incomplete.');
  }
  for (const t of v.transactions) {
    if (!TX_TYPES.includes(t.type) || !Number.isInteger(t.amount) || t.amount <= 0) {
      throw new Error('Backup contains an invalid transaction.');
    }
  }
}

/** Replaces all local data with the backup's contents, atomically. */
export async function restoreBackup(db: SQLiteDatabase, backup: VaultBackup) {
  assertBackup(backup);
  await db.withExclusiveTransactionAsync(async (tx) => {
    await tx.execAsync(
      `DELETE FROM pot_moves; DELETE FROM pots; DELETE FROM investment_topups; DELETE FROM investments; DELETE FROM bill_payments; DELETE FROM bills; DELETE FROM checkins; DELETE FROM budget_plans;
       DELETE FROM transactions; DELETE FROM goals; DELETE FROM categories;`
    );
    await tx.runAsync('DELETE FROM settings WHERE key NOT LIKE ? AND key NOT LIKE ?', `${LOCAL_ONLY_PREFIX}%`, `${DEVICE_PREFIX}%`);
    for (const c of backup.categories) {
      await tx.runAsync(
        'INSERT INTO categories (id, name, type, archived, bucket) VALUES (?, ?, ?, ?, ?)',
        c.id,
        c.name,
        c.type,
        c.archived ?? 0,
        c.bucket ?? null
      );
    }
    // Format-1 backups have no buckets: fill in the defaults.
    await applyDefaultBuckets(tx);
    for (const g of backup.goals ?? []) {
      await tx.runAsync(
        'INSERT INTO goals (id, name, target, target_date, emoji, archived, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        g.id,
        g.name,
        g.target,
        g.target_date,
        g.emoji,
        g.archived,
        g.created_at
      );
    }
    for (const t of backup.transactions) {
      await tx.runAsync(
        `INSERT INTO transactions (id, type, category_id, amount, note, date, created_at, updated_at, goal_id, pot_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        t.id,
        t.type,
        t.category_id,
        t.amount,
        t.note ?? '',
        t.date,
        t.created_at,
        t.updated_at,
        t.goal_id ?? null,
        t.pot_id ?? null
      );
    }
    for (const s of backup.settings) {
      if (isLocalOnly(s.key)) continue;
      await tx.runAsync('INSERT INTO settings (key, value) VALUES (?, ?)', s.key, s.value);
    }
    for (const p of backup.budgetPlans ?? []) {
      await tx.runAsync(
        `INSERT INTO budget_plans (id, cycle_start, cycle_end, income, needs_pct, wants_pct, savings_pct,
           income_tx_id, savings_tx_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        p.id,
        p.cycle_start,
        p.cycle_end,
        p.income,
        p.needs_pct,
        p.wants_pct,
        p.savings_pct,
        p.income_tx_id,
        p.savings_tx_id,
        p.created_at,
        p.updated_at
      );
    }
    for (const c of backup.checkins ?? []) {
      await tx.runAsync(
        'INSERT INTO checkins (date, on_budget, note, created_at) VALUES (?, ?, ?, ?)',
        c.date,
        c.on_budget,
        c.note ?? '',
        c.created_at
      );
    }
    for (const b of backup.bills ?? []) {
      await tx.runAsync(
        'INSERT INTO bills (id, name, amount, category_id, due_day, active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        b.id,
        b.name,
        b.amount,
        b.category_id,
        b.due_day,
        b.active,
        b.created_at
      );
    }
    for (const p of backup.billPayments ?? []) {
      await tx.runAsync(
        'INSERT INTO bill_payments (bill_id, due_date, transaction_id, paid_at) VALUES (?, ?, ?, ?)',
        p.bill_id,
        p.due_date,
        p.transaction_id,
        p.paid_at
      );
    }
    for (const i of backup.investments ?? []) {
      await tx.runAsync(
        `INSERT INTO investments (id, name, kind, amount, rate_bp, compounding, start_date, maturity_date,
           current_value, value_date, status, saving_tx_id, payout_tx_id, closed_at, renewed, funding_move_id, received, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        i.id,
        i.name,
        i.kind,
        i.amount,
        i.rate_bp,
        i.compounding,
        i.start_date,
        i.maturity_date,
        i.current_value,
        i.value_date,
        i.status,
        i.saving_tx_id,
        i.payout_tx_id,
        i.closed_at,
        i.renewed ?? 0,
        i.funding_move_id ?? null,
        i.received ?? null,
        i.created_at
      );
    }
    for (const t of backup.investmentTopUps ?? []) {
      await tx.runAsync(
        'INSERT INTO investment_topups (id, investment_id, date, amount, transaction_id, funding_move_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        t.id,
        t.investment_id,
        t.date,
        t.amount,
        t.transaction_id,
        t.funding_move_id ?? null,
        t.created_at
      );
    }
    for (const p of backup.pots ?? []) {
      await tx.runAsync(
        'INSERT INTO pots (id, name, emoji, rate_bp, compounding, archived, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        p.id,
        p.name,
        p.emoji,
        p.rate_bp,
        p.compounding,
        p.archived,
        p.created_at
      );
    }
    for (const m of backup.potMoves ?? []) {
      await tx.runAsync(
        'INSERT INTO pot_moves (id, kind, pot_id, to_pot_id, amount, date, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        m.id,
        m.kind,
        m.pot_id,
        m.to_pot_id,
        m.amount,
        m.date,
        m.note ?? '',
        m.created_at
      );
    }
  });
}

/** Lets the user pick a backup file. Returns `null` if they cancel. */
export async function pickBackupFile(): Promise<VaultBackup | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/json', 'text/plain', '*/*'],
    copyToCacheDirectory: true,
  });
  if (result.canceled) return null;
  const copy = new File(result.assets[0].uri);
  try {
    return parseBackup(await copy.text());
  } finally {
    // The picker copied the file into Vault's cache — don't leave a readable copy of your data behind.
    try {
      copy.delete();
    } catch {
      // already gone
    }
  }
}

export function parseBackup(text: string): VaultBackup {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Could not read this file. Pick a Vault backup (.json).');
  }
  assertBackup(parsed);
  return parsed;
}

/**
 * Cheap content fingerprint (FNV-1a) that ignores `exportedAt`, so two backups of the
 * same data compare equal. Used to skip uploads when nothing changed.
 */
export function backupFingerprint(backup: VaultBackup) {
  const text = JSON.stringify([
    backup.categories,
    backup.transactions,
    backup.settings,
    backup.budgetPlans ?? [],
    backup.checkins ?? [],
    backup.bills ?? [],
    backup.billPayments ?? [],
    backup.goals ?? [],
    backup.investments ?? [],
    backup.investmentTopUps ?? [],
    backup.pots ?? [],
    backup.potMoves ?? [],
  ]);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16);
}
