import { guess } from './categories';

/** The category to offer for a typed description, limited to the ones this account has. */
export function suggest(description: string, categories: string[], aliases: Record<string, string> = {}) {
  const text = description.toLowerCase();
  const named = categories.find((c) => c !== 'Other' && text.includes(c.toLowerCase()));
  if (named) return named;
  // The built-in rules answer with built-in names, so follow any rename.
  const guessed = guess(description);
  const current = aliases[guessed] ?? guessed;
  return categories.includes(current) ? current : 'Other';
}
