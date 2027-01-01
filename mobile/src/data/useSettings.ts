import { CATS, guess } from '../logic/categories';
import { useLoad } from './useLoad';

export type Settings = { categories: string[]; fixed: Record<string, boolean>; open: number; fund: number };

export function useSettings() {
  const view = useLoad<Settings>('/v1/settings');
  return {
    categories: view.data?.categories ?? (CATS as string[]),
    fixed: view.data?.fixed ?? {},
    open: view.data?.open ?? 0,
    fund: view.data?.fund ?? 0,
    loaded: !!view.data,
    reload: view.reload,
  };
}

/** The category to offer for a typed description, limited to the ones this account has. */
export function suggest(description: string, categories: string[]) {
  const text = description.toLowerCase();
  const named = categories.find((c) => c !== 'Other' && text.includes(c.toLowerCase()));
  if (named) return named;
  const guessed = guess(description);
  return categories.includes(guessed) ? guessed : 'Other';
}
