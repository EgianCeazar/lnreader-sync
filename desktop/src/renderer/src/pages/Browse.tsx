import { useMemo, useState } from 'react';
import type { InstalledPlugin, PluginItem } from '@shared/types';
import type { Navigate } from '../App';
import { errorText, toast } from '../state';
import {
  EmptyState,
  IconButton,
  openMenu,
  PageHeader,
  SearchBox,
  Segmented,
} from '../ui';
import { imageUrl, useAsync } from '../util';

export function BrowsePage({ go }: { go: Navigate }) {
  const [tab, setTab] = useState<'sources' | 'extensions'>('sources');
  const installed = useAsync(() => window.api.listInstalledPlugins(), []);
  const available = useAsync(() => window.api.listAvailablePlugins(), []);
  const [busy, setBusy] = useState<string | null>(null);
  const [lang, setLang] = useState('all');
  const [query, setQuery] = useState('');

  const act = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id);
    try {
      await fn();
      await installed.reload();
    } catch (e) {
      toast(errorText(e), 'error');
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
  const matches = (p: PluginItem) =>
    (lang === 'all' || p.lang === lang) &&
    (!q || norm(p.name + ' ' + p.id + ' ' + p.site).includes(q));
  const filtered = (available.data?.plugins ?? []).filter(matches);
  // Updates show once the repository list has loaded.
  const withUpdates: InstalledPlugin[] = (installed.data ?? [])
    .map(p => {
      const remote = available.data?.plugins.find(r => r.id === p.id);
      return {
        ...p,
        hasUpdate: remote ? isNewer(remote.version, p.version) : false,
      };
    })
    .filter(matches);
  const updatable = withUpdates.filter(p => p.hasUpdate);

  const update = (p: InstalledPlugin) =>
    act(p.id, () =>
      window.api.installPlugin(
        available.data!.plugins.find(r => r.id === p.id)!,
      ),
    );

  return (
    <div className="page">
      <PageHeader title="Browse">
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'sources', label: 'Sources', icon: 'source' },
            { value: 'extensions', label: 'Extensions', icon: 'extensions' },
          ]}
        />
        <SearchBox
          value={query}
          onChange={setQuery}
          placeholder={
            tab === 'sources' ? 'Search sources' : 'Search extensions'
          }
        />
        <select
          value={lang}
          onChange={e => setLang(e.target.value)}
          title="Language"
        >
          <option value="all">All languages</option>
          {langs.map(l => (
            <option key={l}>{l}</option>
          ))}
        </select>
        <IconButton
          icon="refresh"
          title="Reload repositories"
          onClick={() => available.reload()}
        />
      </PageHeader>

      {tab === 'sources' && (
        <>
          {installed.data?.length === 0 && (
            <EmptyState icon="extensions" title="No sources installed">
              <p className="muted">Install extensions to browse novel sites.</p>
              <button className="btn" onClick={() => setTab('extensions')}>
                Install extensions
              </button>
            </EmptyState>
          )}
          {updatable.length > 0 && (
            <div className="notice">
              {updatable.length} extension update
              {updatable.length > 1 ? 's' : ''} available
              <button
                className="btn small"
                onClick={async () => {
                  for (const p of updatable) await update(p);
                }}
              >
                Update all
              </button>
            </div>
          )}
          <ul className="rows">
            {withUpdates.map(p => (
              <li key={p.id}>
                <div
                  className="row"
                  role="button"
                  tabIndex={0}
                  onClick={() =>
                    go({ name: 'source', pluginId: p.id, pluginName: p.name })
                  }
                  onKeyDown={e =>
                    e.key === 'Enter' &&
                    go({ name: 'source', pluginId: p.id, pluginName: p.name })
                  }
                  onContextMenu={e =>
                    openMenu(e, [
                      {
                        label: 'Open',
                        icon: 'source',
                        onClick: () =>
                          go({
                            name: 'source',
                            pluginId: p.id,
                            pluginName: p.name,
                          }),
                      },
                      {
                        label: 'Open site in browser',
                        icon: 'web',
                        onClick: () => window.api.openInBrowser(p.id),
                      },
                      'divider',
                      {
                        label: 'Uninstall',
                        icon: 'delete',
                        danger: true,
                        onClick: () =>
                          act(p.id, () => window.api.uninstallPlugin(p.id)),
                      },
                    ])
                  }
                >
                  <PluginIcon p={p} />
                  <div className="row-text">
                    <strong>{p.name}</strong>
                    <span className="muted small">
                      {p.lang} · v{p.version}
                    </span>
                  </div>
                  <span className="row-actions">
                    {p.hasUpdate && (
                      <button
                        className="btn small"
                        disabled={busy === p.id}
                        onClick={e => {
                          e.stopPropagation();
                          update(p);
                        }}
                      >
                        {busy === p.id ? 'Updating…' : 'Update'}
                      </button>
                    )}
                    <IconButton
                      icon="web"
                      title="Open site in browser"
                      onClick={e => {
                        e.stopPropagation();
                        window.api.openInBrowser(p.id);
                      }}
                    />
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {tab === 'extensions' && (
        <>
          {available.loading && <p className="muted">Loading repositories…</p>}
          {available.error && <p className="error">{available.error}</p>}
          {available.data?.failed.map(u => (
            <p key={u} className="error">
              Could not load repository {u}
            </p>
          ))}
          <ul className="rows">
            {filtered.map(p => (
              <li key={p.id}>
                <div className="row static">
                  <PluginIcon p={p} />
                  <div className="row-text">
                    <strong>{p.name}</strong>
                    <span className="muted small">
                      {p.lang} · v{p.version} · {p.site}
                    </span>
                  </div>
                  <span className="row-actions">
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
                        onClick={() =>
                          act(p.id, () => window.api.installPlugin(p))
                        }
                      >
                        {busy === p.id ? 'Installing…' : 'Install'}
                      </button>
                    )}
                  </span>
                </div>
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
