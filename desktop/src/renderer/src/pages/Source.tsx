import { useEffect, useRef, useState } from 'react';
import type { NovelItem } from '@shared/types';
import type { Navigate } from '../App';
import { NovelCard } from '../components';
import { useSettings } from '../state';
import { IconButton, PageHeader, SearchBox, Segmented } from '../ui';

type Mode =
  | { kind: 'popular' }
  | { kind: 'latest' }
  | { kind: 'search'; term: string };

export function SourcePage({
  pluginId,
  pluginName,
  go,
  back,
}: {
  pluginId: string;
  pluginName: string;
  go: Navigate;
  back?: () => void;
}) {
  const { settings } = useSettings();
  const [mode, setMode] = useState<Mode>({ kind: 'popular' });
  const [items, setItems] = useState<NovelItem[]>([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [term, setTerm] = useState('');
  const request = useRef(0);
  const sentinel = useRef<HTMLDivElement>(null);

  const load = async (m: Mode, p: number) => {
    const id = ++request.current;
    setLoading(true);
    setError(null);
    try {
      const res =
        m.kind === 'search'
          ? await window.api.searchNovels(pluginId, m.term, p)
          : await window.api.popularNovels(pluginId, p, m.kind === 'latest');
      if (id !== request.current) return;
      setItems(prev => {
        const seen = new Set(prev.map(i => i.path));
        const fresh = res.filter(i => !seen.has(i.path));
        if (!fresh.length) setDone(true);
        return p === 1 ? res : [...prev, ...fresh];
      });
      setPage(p);
    } catch (e) {
      if (id === request.current)
        setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (id === request.current) setLoading(false);
    }
  };

  useEffect(() => {
    setItems([]);
    setDone(false);
    load(mode, 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  // Infinite scroll: load the next page when the end comes into view.
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const obs = new IntersectionObserver(entries => {
      if (
        entries[0].isIntersecting &&
        !loading &&
        !done &&
        !error &&
        items.length
      )
        load(mode, page + 1);
    });
    obs.observe(el);
    return () => obs.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, done, error, items.length, page, mode]);

  const display =
    settings.libraryDisplay === 'list' ? 'list' : settings.libraryDisplay;

  return (
    <div className="page">
      <PageHeader title={pluginName} back={back}>
        <form
          onSubmit={e => {
            e.preventDefault();
            setMode(
              term.trim()
                ? { kind: 'search', term: term.trim() }
                : { kind: 'popular' },
            );
          }}
        >
          <SearchBox
            value={term}
            onChange={v => {
              setTerm(v);
              if (!v && mode.kind === 'search') setMode({ kind: 'popular' });
            }}
            placeholder={`Search ${pluginName} (Enter)`}
          />
        </form>
        <Segmented
          value={mode.kind === 'search' ? ('search' as const) : mode.kind}
          onChange={v => v !== 'search' && setMode({ kind: v })}
          options={[
            { value: 'popular', label: 'Popular' },
            { value: 'latest', label: 'Latest' },
            ...(mode.kind === 'search'
              ? [{ value: 'search' as const, label: 'Search' }]
              : []),
          ]}
        />
        <IconButton
          icon="web"
          title="Open in browser"
          onClick={() => window.api.openInBrowser(pluginId)}
        />
      </PageHeader>
      {error && (
        <div className="error-box">
          <p>{error}</p>
          <p className="muted">
            If the site shows a Cloudflare or captcha check, open it in the
            browser, pass the check, close the window and retry.
          </p>
          <div className="actions">
            <button
              className="btn small"
              onClick={() => window.api.openInBrowser(pluginId)}
            >
              Open in browser
            </button>
            <button
              className="btn small ghost"
              onClick={() => load(mode, page)}
            >
              Retry
            </button>
          </div>
        </div>
      )}
      <div
        className={display === 'list' ? 'novel-list' : 'grid'}
        style={
          { '--cover-w': settings.coverSize + 'px' } as React.CSSProperties
        }
      >
        {items.map(n => (
          <NovelCard
            key={n.path}
            name={n.name}
            cover={n.cover}
            pluginId={pluginId}
            display={display}
            onClick={() => go({ name: 'novel', pluginId, path: n.path })}
          />
        ))}
      </div>
      <div ref={sentinel} className="sentinel" />
      {loading && <p className="muted center">Loading…</p>}
      {!loading && !error && items.length === 0 && (
        <p className="muted center">No results.</p>
      )}
    </div>
  );
}
