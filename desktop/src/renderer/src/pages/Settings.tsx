import { useState } from 'react';
import type { ImportResult } from '@shared/types';
import { useAsync } from '../util';
import { SyncPanel } from './SyncPanel';

export function SettingsPage() {
  const repos = useAsync(() => window.api.listRepositories(), []);
  const cats = useAsync(() => window.api.getCategories(), []);
  const [repoUrl, setRepoUrl] = useState('');
  const [catName, setCatName] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const act = async (fn: () => Promise<void>) => {
    setError(null);
    setMsg(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const describe = (r: ImportResult) =>
    `Imported ${r.novels} novels (${r.chapters} chapters) and ${r.categories} categories. ` +
    `Installed ${r.pluginsInstalled} plugins.` +
    (r.failedNovels ? ` ${r.failedNovels} novels failed.` : '') +
    (r.pluginsFailed.length
      ? ` Could not install: ${r.pluginsFailed.join(', ')}.`
      : '');

  return (
    <div className="settings">
      <header className="page-header">
        <h1>Settings</h1>
      </header>
      {msg && <p className="ok">{msg}</p>}
      {error && <p className="error">{error}</p>}

      <SyncPanel />

      <section className="panel">
        <h2>Backup &amp; restore</h2>
        <p className="muted">
          Uses the same .zip format as LNReader on Android (More → Backup and
          restore). Importing merges into this library: nothing already read
          here becomes unread.
        </p>
        <div className="actions">
          <button
            className="btn"
            disabled={busy}
            onClick={() =>
              act(async () => {
                const r = await window.api.importBackup();
                if (r) setMsg(describe(r));
              })
            }
          >
            {busy ? 'Working…' : 'Import backup from phone'}
          </button>
          <button
            className="btn ghost"
            disabled={busy}
            onClick={() =>
              act(async () => {
                const f = await window.api.exportBackup();
                if (f) setMsg(`Saved ${f}`);
              })
            }
          >
            Export backup for phone
          </button>
        </div>
        <p className="muted small">
          Restoring on Android replaces each backed-up novel's chapter list.
          Import the phone's newest backup here first, then export, so reading
          done on the phone isn't lost.
        </p>
      </section>

      <section className="panel">
        <h2>Plugin repositories</h2>
        <ul className="simple-list">
          {repos.data?.map(r => (
            <li key={r.id}>
              <code>{r.url}</code>
              <button
                className="btn small ghost"
                onClick={() =>
                  act(async () => {
                    await window.api.removeRepository(r.id);
                    await repos.reload();
                  })
                }
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
        <form
          className="inline-form"
          onSubmit={e => {
            e.preventDefault();
            act(async () => {
              await window.api.addRepository(repoUrl);
              setRepoUrl('');
              await repos.reload();
            });
          }}
        >
          <input
            placeholder="https://…/plugins.min.json"
            value={repoUrl}
            onChange={e => setRepoUrl(e.target.value)}
          />
          <button className="btn small">Add repository</button>
        </form>
      </section>

      <section className="panel">
        <h2>Categories</h2>
        <ul className="simple-list">
          {cats.data?.map(c => (
            <li key={c.id}>
              {c.name}
              {c.id > 2 && (
                <button
                  className="btn small ghost"
                  onClick={() =>
                    act(async () => {
                      await window.api.deleteCategory(c.id);
                      await cats.reload();
                    })
                  }
                >
                  Delete
                </button>
              )}
            </li>
          ))}
        </ul>
        <form
          className="inline-form"
          onSubmit={e => {
            e.preventDefault();
            act(async () => {
              await window.api.addCategory(catName);
              setCatName('');
              await cats.reload();
            });
          }}
        >
          <input
            placeholder="New category"
            value={catName}
            onChange={e => setCatName(e.target.value)}
          />
          <button className="btn small">Add</button>
        </form>
      </section>
    </div>
  );
}
