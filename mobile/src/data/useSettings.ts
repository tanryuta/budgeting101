import { CATS } from '../logic/categories';
import { useLoad } from './useLoad';

/** `aliases` maps a renamed built-in category to its new name, such as { Food: 'Groceries' }. */
export type Settings = { categories: string[]; fixed: Record<string, boolean>; open: number; fund: number; aliases?: Record<string, string> };

export function useSettings() {
  const view = useLoad<Settings>('/v1/settings');
  return {
    categories: view.data?.categories ?? (CATS as string[]),
    fixed: view.data?.fixed ?? {},
    open: view.data?.open ?? 0,
    fund: view.data?.fund ?? 0,
    aliases: view.data?.aliases ?? {},
    loaded: !!view.data,
    reload: view.reload,
  };
}

export { suggest } from '../logic/suggest';
