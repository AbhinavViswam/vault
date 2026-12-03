import type { SQLiteDatabase } from 'expo-sqlite';
import { router } from 'expo-router';

import { showAlert } from '@/components/alert';
import { getPaySchedule, getPaySplit, getPlanForCycle } from '@/db/plan-repo';
import { createTransaction, getSetting, listCategories } from '@/db/repo';
import { notifyDataChanged } from '@/db/store';
import { isEarned, periodFor, suggestedSaving } from '@/domain/pay';
import { DEFAULT_CURRENCY, formatMoney } from '@/lib/money';

/**
 * Right after income is logged with + (one way to add money):
 * - monthly salary, no plan yet this month → "Is this your salary? Plan it" (the plan then
 *   replaces this entry, so the salary is never counted twice);
 * - daily / weekly / irregular pay → "Save ₹80 of this?" (the savings share).
 */
export async function afterIncomeLogged(db: SQLiteDatabase, income: { id: number; amount: number; date: string }) {
  const schedule = await getPaySchedule(db);
  if (!isEarned(schedule.frequency)) {
    const cycle = periodFor(new Date(`${income.date}T12:00:00`), schedule);
    if (await getPlanForCycle(db, cycle.start)) return;
    const currency = (await getSetting(db, 'currency')) ?? DEFAULT_CURRENCY;
    showAlert(
      'Is this your salary?',
      `Plan ${formatMoney(income.amount, currency)} now: savings go aside first and you get a daily budget.`,
      [
        { text: 'No, just income', style: 'cancel' },
        {
          text: 'Yes, plan it',
          onPress: () =>
            router.push({
              pathname: '/payday',
              params: { amount: String(income.amount / 100), fromTx: String(income.id) },
            }),
        },
      ],
      { icon: 'payments', tone: 'brand' }
    );
    return;
  }
  await suggestSaving(db, income);
}

/** Daily / weekly / irregular pay: offer to put the savings share aside. */
async function suggestSaving(db: SQLiteDatabase, income: { amount: number; date: string }) {
  const schedule = await getPaySchedule(db);
  if (!isEarned(schedule.frequency)) return;
  const split = await getPaySplit(db);
  const amount = suggestedSaving(income.amount, split);
  if (amount <= 0) return;
  const [currency, categories] = await Promise.all([getSetting(db, 'currency'), listCategories(db, 'saving')]);
  const category = categories[0];
  if (!category) return;
  const fmt = (m: number) => formatMoney(m, currency ?? DEFAULT_CURRENCY);

  showAlert(
    `Save ${fmt(amount)} of this?`,
    `That’s your ${split.savings}% savings share of ${fmt(income.amount)}. Putting it aside now means it never gets spent by accident.`,
    [
      { text: 'Skip', style: 'cancel' },
      {
        text: 'Change amount',
        onPress: () =>
          router.push({ pathname: '/transaction', params: { type: 'saving', amount: String(amount / 100) } }),
      },
      {
        text: `Save ${fmt(amount)}`,
        onPress: async () => {
          await createTransaction(db, {
            type: 'saving',
            category_id: category.id,
            amount,
            note: 'From my pay',
            date: income.date,
          });
          notifyDataChanged();
        },
      },
    ],
    { icon: 'savings', tone: 'brand' }
  );
}
