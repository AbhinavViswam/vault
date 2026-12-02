/**
 * Parses quick-log text like "tea 30", "₹1,200 groceries", "uber 245.50" or "lunch 1.2k"
 * into a note + amount (minor units) + a category guess. Pure, unit-tested.
 */

export type QuickParse = { note: string; amount: number | null; categoryName: string | null };

/** Keyword → default expense category name. Matched against whole words of the note. */
const KEYWORDS: Record<string, string[]> = {
  Food: [
    'tea', 'chai', 'coffee', 'breakfast', 'lunch', 'dinner', 'snack', 'snacks', 'swiggy',
    'zomato', 'biryani', 'pizza', 'burger', 'juice', 'restaurant', 'hotel', 'canteen', 'food',
  ],
  Groceries: [
    'milk', 'vegetables', 'veggies', 'fruits', 'grocery', 'groceries', 'bigbasket', 'blinkit',
    'zepto', 'instamart', 'rice', 'eggs', 'bread', 'supermarket', 'kirana',
  ],
  Transport: [
    'uber', 'ola', 'rapido', 'auto', 'bus', 'metro', 'train', 'petrol', 'diesel', 'fuel',
    'parking', 'toll', 'cab', 'taxi', 'fastag',
  ],
  Bills: [
    'recharge', 'electricity', 'wifi', 'internet', 'broadband', 'bill', 'water', 'gas', 'dth',
    'emi', 'insurance',
  ],
  Rent: ['rent'],
  Shopping: ['amazon', 'flipkart', 'myntra', 'meesho', 'clothes', 'shoes', 'shopping', 'ajio'],
  Health: ['medicine', 'medicines', 'doctor', 'pharmacy', 'hospital', 'clinic', 'gym', 'tablets'],
  Entertainment: ['movie', 'movies', 'netflix', 'hotstar', 'prime', 'spotify', 'game', 'games', 'concert'],
  Education: ['books', 'book', 'course', 'tuition', 'fees', 'exam', 'stationery'],
};

const AMOUNT_RE = /^(?:₹|rs\.?|inr)?(\d{1,3}(?:,\d{2,3})+|\d+)(?:\.(\d{1,2}))?(k)?$/i;

function parseAmountToken(token: string): number | null {
  const m = AMOUNT_RE.exec(token);
  if (!m) return null;
  const whole = Number(m[1].replace(/,/g, ''));
  const frac = m[2] ? Number(m[2].padEnd(2, '0')) : 0;
  let minor = whole * 100 + frac;
  if (m[3]) minor *= 1000; // "1.2k" → 1200
  return minor > 0 ? minor : null;
}

const titleCase = (s: string) => s.replace(/\b\p{L}/gu, (c) => c.toUpperCase());

export function guessCategoryName(note: string): string | null {
  const words = note.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
  for (const [category, keys] of Object.entries(KEYWORDS)) {
    if (words.some((w) => keys.includes(w))) return category;
  }
  return null;
}

/**
 * @param history Recent notes the user logged with their category — an exact earlier note
 * ("tea" → Food) wins over the built-in keywords, so the app learns the user's habits.
 */
export function parseQuickLog(
  text: string,
  history: { note: string; categoryName: string }[] = []
): QuickParse {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  let amount: number | null = null;
  const rest: string[] = [];
  // Use the last token that looks like money ("bus 2 tickets 40" → 40).
  for (let i = tokens.length - 1; i >= 0; i--) {
    const value: number | null = amount === null ? parseAmountToken(tokens[i]) : null;
    if (value !== null) amount = value;
    else rest.unshift(tokens[i]);
  }
  const note = titleCase(rest.join(' '));
  const remembered = history.find((h) => h.note.toLowerCase() === note.toLowerCase());
  return {
    note,
    amount,
    categoryName: note ? (remembered?.categoryName ?? guessCategoryName(note)) : null,
  };
}
