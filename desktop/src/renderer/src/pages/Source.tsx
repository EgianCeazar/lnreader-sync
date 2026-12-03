import { useEffect, useRef, useState } from 'react';
import type { NovelItem } from '@shared/types';
import type { Navigate } from '../App';
import { NovelCard } from '../components';

type Mode =
  | { kind: 'popular' }
  | { kind: 'latest' }
  | { kind: 'search'; term: string };

export function SourcePage({
  pluginId,
  pluginName,
  go,
}: {
  pluginId: string;
  pluginName: string;
  go: Navigate;
}) {
  const [mode, setMode] = useState<Mode>({ kind: 'popular' });
  const [items, setItems] = useState<NovelItem[]>([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [term, setTerm] = useState('');
  const request = useRef(0);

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

  return (
    <div>
      <header className="page-header">
        <h1>{pluginName}</h1>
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
          <input
            className="search"
            placeholder={`Search ${pluginName}…`}
            value={term}
            onChange={e => setTerm(e.target.value)}
          />
        </form>
        <div className="tabs">
          <button
            className={mode.kind === 'popular' ? 'on' : ''}
            onClick={() => setMode({ kind: 'popular' })}
          >
            Popular
          </button>
          <button
            className={mode.kind === 'latest' ? 'on' : ''}
            onClick={() => setMode({ kind: 'latest' })}
          >
            Latest
          </button>
        </div>
        <button
          className="btn small ghost"
          onClick={() => window.api.openInBrowser(pluginId)}
        >
          Open in browser
        </button>
      </header>
      {error && (
        <div className="error-box">
          <p>{error}</p>
          <p className="muted">
            If the site shows a Cloudflare or captcha check, open it in the
            browser, pass the check, close the window and retry.
          </p>
          <button
            className="btn small"
            onClick={() => window.api.openInBrowser(pluginId)}
          >
            Open in browser
          </button>{' '}
          <button className="btn small ghost" onClick={() => load(mode, page)}>
            Retry
          </button>
        </div>
      )}
      <div className="grid">
        {items.map(n => (
          <NovelCard
            key={n.path}
            name={n.name}
            cover={n.cover}
            pluginId={pluginId}
            onClick={() => go({ name: 'novel', pluginId, path: n.path })}
          />
        ))}
      </div>
      {loading && <p className="muted center">Loading…</p>}
      {!loading && !error && items.length > 0 && !done && (
        <div className="center">
          <button className="btn" onClick={() => load(mode, page + 1)}>
            Load more
          </button>
        </div>
      )}
      {!loading && !error && items.length === 0 && (
        <p className="muted center">No results.</p>
      )}
    </div>
  );
}
