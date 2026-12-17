/** Offline gift-idea helper for the mock (source 'sample'). It sees only the wishlist and the budget, never who the receiver is. */
import type { WishItem } from '../../domain/types';

export function sampleIdeas(wishlist: WishItem[], budgetMin: number, budgetMax: number, currency: string): string[] {
  const money = (n: number): string => `${currency} ${Math.round(n)}`;
  const mid = (budgetMin + budgetMax) / 2;
  const ideas: string[] = [];
  const within = wishlist.filter((w) => w.price === undefined || w.price <= budgetMax);
  const over = wishlist.filter((w) => w.price !== undefined && w.price > budgetMax);

  for (const w of within.slice(0, 2)) ideas.push(`"${w.title}" is on their list and fits the budget, so it is a safe choice.`);
  for (const w of over.slice(0, 1)) ideas.push(`"${w.title}" is above the budget. Look for a smaller or simpler version under ${money(budgetMax)}.`);
  const anchor = (within[2] ?? within[0] ?? wishlist[0])?.title;
  if (anchor) ideas.push(`Something that goes with "${anchor}", such as a small accessory or refill, for about ${money(mid / 2)}.`);
  ideas.push(`A handwritten note with a local treat, around ${money(budgetMin || mid / 3)} to ${money(mid)}.`);
  ideas.push(`Two or three small things from their list bundled together, up to ${money(budgetMax)} in total.`);
  return [...new Set(ideas)].slice(0, 5);
}
