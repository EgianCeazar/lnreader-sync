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
    // oxlint-disable-next-line react/use-memo -- callers pass their own deps
  }, deps);
  useEffect(() => {
    run();
  }, [run]);
  return { data, error, loading, reload: run, setData };
}
