import { useMemo, useState } from 'react';
import type { InstalledPlugin, PluginItem } from '@shared/types';
import type { Navigate } from '../App';
import { imageUrl, useAsync } from '../util';

export function BrowsePage({ go }: { go: Navigate }) {
  const [tab, setTab] = useState<'sources' | 'extensions'>('sources');
  const installed = useAsync(() => window.api.listInstalledPlugins(), []);
  const available = useAsync(() => window.api.listAvailablePlugins(), []);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lang, setLang] = useState('all');
  const [query, setQuery] = useState('');

  const reloadInstalled = () => installed.reload();
  const act = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id);
    setError(null);
    try {
      await fn();
      await reloadInstalled();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const installedIds = new Set(installed.data?.map(p => p.id));
  const langs = useMemo(
    () => [...new Set((available.data?.plugins ?? []).map(p => p.lang))].sort(),
    [available.data],
  );
  // "novelfire" should find "Novel Fire": compare without spaces/punctuation,
  // against the name, the plugin id and the site.
  const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const q = norm(query);
  const filtered = (available.data?.plugins ?? []).filter(
    p =>
      (lang === 'all' || p.lang === lang) &&
      (!q || norm(p.name + ' ' + p.id + ' ' + p.site).includes(q)),
  );
  // Updates show once the repository list has loaded.
  const withUpdates: InstalledPlugin[] = (installed.data ?? []).map(p => {
    const remote = available.data?.plugins.find(r => r.id === p.id);
    return {
      ...p,
      hasUpdate: remote ? isNewer(remote.version, p.version) : false,
    };
  });

  return (
    <div>
      <header className="page-header">
        <h1>Browse</h1>
        <div className="tabs">
          <button
            className={tab === 'sources' ? 'on' : ''}
            onClick={() => setTab('sources')}
          >
            Sources
          </button>
          <button
            className={tab === 'extensions' ? 'on' : ''}
            onClick={() => setTab('extensions')}
          >
            Extensions
          </button>
        </div>
      </header>
      {error && <p className="error">{error}</p>}

      {tab === 'sources' && (
        <>
          {installed.data?.length === 0 && (
            <div className="empty">
              <p>No sources installed.</p>
              <button className="btn" onClick={() => setTab('extensions')}>
                Install extensions
              </button>
            </div>
          )}
          <ul className="plugin-list">
            {withUpdates.map(p => (
              <li key={p.id}>
                <button
                  className="row"
                  onClick={() =>
                    go({ name: 'source', pluginId: p.id, pluginName: p.name })
                  }
                >
                  <PluginIcon p={p} />
                  <div className="row-text">
                    <strong>{p.name}</strong>
                    <span className="muted">
                      {p.lang} · v{p.version}
                    </span>
                  </div>
                </button>
                {p.hasUpdate && (
                  <button
                    className="btn small"
                    disabled={busy === p.id}
                    onClick={() =>
                      act(p.id, () =>
                        window.api.installPlugin(
                          available.data!.plugins.find(r => r.id === p.id)!,
                        ),
                      )
                    }
                  >
                    {busy === p.id ? 'Updating…' : 'Update'}
                  </button>
                )}
                <button
                  className="btn small ghost"
                  onClick={() => window.api.openInBrowser(p.id)}
                >
                  Open site
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {tab === 'extensions' && (
        <>
          <div className="toolbar">
            <input
              className="search"
              placeholder="Search extensions…"
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
            <select value={lang} onChange={e => setLang(e.target.value)}>
              <option value="all">All languages</option>
              {langs.map(l => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </div>
          {available.loading && <p className="muted">Loading repositories…</p>}
          {available.error && <p className="error">{available.error}</p>}
          {available.data?.failed.map(u => (
            <p key={u} className="error">
              Could not load repository {u}
            </p>
          ))}
          <ul className="plugin-list">
            {filtered.map(p => (
              <li key={p.id}>
                <div className="row static">
                  <PluginIcon p={p} />
                  <div className="row-text">
                    <strong>{p.name}</strong>
                    <span className="muted">
                      {p.lang} · v{p.version} · {p.site}
                    </span>
                  </div>
                </div>
                {installedIds.has(p.id) ? (
                  <button
                    className="btn small ghost"
                    disabled={busy === p.id}
                    onClick={() =>
                      act(p.id, () => window.api.uninstallPlugin(p.id))
                    }
                  >
                    Uninstall
                  </button>
                ) : (
                  <button
                    className="btn small"
                    disabled={busy === p.id}
                    onClick={() => act(p.id, () => window.api.installPlugin(p))}
                  >
                    {busy === p.id ? 'Installing…' : 'Install'}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function PluginIcon({ p }: { p: PluginItem }) {
  return (
    <img
      className="plugin-icon"
      src={imageUrl(p.iconUrl, '')}
      alt=""
      onError={e => (e.currentTarget.style.visibility = 'hidden')}
    />
  );
}

function isNewer(a: string, b: string) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  }
  return false;
}
