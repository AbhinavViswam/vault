/**
 * "Friendly nudges": one light message around noon — a different one every day, rotating through
 * how's-your-day, money check-ins, wellness and tips. Not data-driven; separate from the
 * 3-a-day limit and switchable on its own (Settings → Reminders). Pure and tested.
 */

export type Friendly = { title: string; body: string; url: string };

/** Interleaved so consecutive days get different kinds of message. */
export const FRIENDLY: Friendly[] = [
  { title: 'How’s your day going? ☀️', body: 'Log anything you’ve spent so far and see where you stand.', url: '/quick-log' },
  { title: 'How are your savings looking? 🐷', body: 'Take a quick peek — watching it grow is half the fun.', url: '/goals' },
  { title: 'It’s noon — had enough water? 💧', body: 'Grab a glass. Free, healthy, and zero impact on your budget.', url: '/' },
  { title: 'Tiny tip 💡', body: 'Want something over ₹2,000? Wait 24 hours. If you still want it, it’s probably worth it.', url: '/coach' },
  { title: 'Thinking of buying something? 🛍️', body: 'Ask Vault “Can I afford it?” before you tap Pay.', url: '/coach' },
  { title: 'Lunch break? 🍱', body: 'If you paid for it, log it now — 5 seconds, then forget about it.', url: '/quick-log' },
  { title: 'Stretch time 🙆', body: 'Stand up, roll your shoulders, breathe. Your money’s fine — Vault is watching it.', url: '/' },
  { title: 'Small saves add up 📈', body: '₹50 a day is ₹18,000 a year. Not bad for skipping one snack.', url: '/goals' },
  { title: 'Quick check-in 👋', body: 'Doing okay today? A glance at your budget takes 3 seconds.', url: '/' },
  { title: 'Any UPI payments today? 📲', body: 'Those quick scans add up fast. Add them before they vanish from memory.', url: '/quick-log' },
  { title: 'Water break 💧', body: 'Halfway through the day — top up. Hydrated brains make better money calls.', url: '/' },
  { title: 'Pay yourself first 💰', body: 'Savings go aside before spending, not after. That’s the whole trick.', url: '/goals' },
  { title: 'Something on your wishlist? ✨', body: 'Turn it into a goal and watch it fill up instead of the cart.', url: '/goals' },
  { title: 'How’s the week treating you? 🌤️', body: 'Open Vault and see how many days you stayed on budget.', url: '/plan' },
  { title: 'Eyes off the screen 👀', body: 'Look at something far away for 20 seconds. Then log that coffee. ☕', url: '/quick-log' },
  { title: 'Subscriptions check 🔁', body: 'Paying for anything you don’t use any more? Cancelling one is instant savings.', url: '/plan' },
];

const dayNumber = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
};

/** The friendly message for a given day (`YYYY-MM-DD`) — stable for the day, different the next. */
export function friendlyFor(day: string): Friendly {
  return FRIENDLY[((dayNumber(day) % FRIENDLY.length) + FRIENDLY.length) % FRIENDLY.length];
}
