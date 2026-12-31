import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useRef, useState } from 'react';
import { cachedGet } from './api';

/** Loads a GET path when the screen appears and whenever the path changes. */
export function useLoad<T>(path: string) {
  const [state, setState] = useState<{ path: string; data?: T; error?: string; offline?: boolean }>({ path });
  const latest = useRef(path);
  latest.current = path;
  const reload = useCallback(async () => {
    try {
      const out = await cachedGet<T>(path);
      // A slow answer for a month the user has already left is ignored.
      if (latest.current === path) setState({ path, data: out.data, offline: out.offline });
    } catch (e) {
      if (latest.current === path) setState({ path, error: (e as Error).message });
    }
  }, [path]);
  useFocusEffect(useCallback(() => void reload(), [reload]));
  return { ...(state.path === path ? state : { path }), reload } as typeof state & { reload: () => Promise<void> };
}
