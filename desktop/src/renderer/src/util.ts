import { useCallback, useEffect, useState } from 'react';

/** Covers and images go through the app's lnimg: protocol (see main/index.ts). */
export function imageUrl(
  url: string | null | undefined,
  pluginId: string,
): string | undefined {
  if (!url) return undefined;
  if (url.startsWith('data:') || url.startsWith('lnimg:')) return url;
  if (url.startsWith('//')) url = 'https:' + url;
  return `lnimg://img/?p=${encodeURIComponent(pluginId)}&u=${encodeURIComponent(
    url,
  )}`;
}

/** Runs an async loader and tracks loading / error state. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const run = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await fn());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    run();
  }, [run]);
  return { data, error, loading, reload: run, setData };
}

export function timeAgo(iso: string | null): string {
  if (!iso) return '';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString();
}

export interface ReaderPrefs {
  fontSize: number;
  lineHeight: number;
  width: number;
  font: string;
  theme: 'dark' | 'sepia' | 'light';
}

const PREFS_KEY = 'readerPrefs';
export const defaultPrefs: ReaderPrefs = {
  fontSize: 19,
  lineHeight: 1.7,
  width: 760,
  font: 'Georgia, serif',
  theme: 'dark',
};

export function loadPrefs(): ReaderPrefs {
  try {
    return {
      ...defaultPrefs,
      ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}'),
    };
  } catch {
    return defaultPrefs;
  }
}
export function savePrefs(p: ReaderPrefs) {
  localStorage.setItem(PREFS_KEY, JSON.stringify(p));
}
