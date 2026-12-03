import { useEffect, useState } from 'react';
import type { SyncRunResult, SyncStatus } from '@shared/types';
import { formatDate } from '../state';

export function SyncPanel() {
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [clientId, setClientId] = useState('');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => setStatus(await window.api.getSyncStatus());
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 5000);
    return () => clearInterval(t);
  }, []);

  const act = async (label: string, fn: () => Promise<string | void>) => {
    setBusy(label);
    setError(null);
    setMsg(null);
    try {
      const m = await fn();
      if (m) setMsg(m);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
      refresh();
    }
  };

  const describe = (r: SyncRunResult) =>
    `Synced: ${r.appliedFields} change(s) received, ${r.pushedRecords} sent` +
    (r.devices.length ? ` · ${r.devices.length} device(s) in sync` : '');

  if (!status) return null;

  return (
    <section className="panel">
      <h2>Sync with LNReader on Android</h2>
      <p className="muted">
        Library, categories, read chapters, reading progress and bookmarks sync
        between devices. Chapter text is not synced; each device downloads it
        from the source.
      </p>
      {msg && <p className="ok">{msg}</p>}
      {error && <p className="error">{error}</p>}

      {status.enabled ? (
        <>
          <p>
            <strong>On</strong> via{' '}
            {status.mode === 'drive'
              ? `Google Drive (${status.googleEmail ?? 'signed in'})`
              : `folder ${status.folder}`}
            {' · '}
            {status.syncing
              ? 'syncing…'
              : status.lastSync
              ? `last synced ${formatDate(status.lastSync, 'relative')}`
              : 'not synced yet'}
            {status.pending ? ` · ${status.pending} change(s) waiting` : ''}
          </p>
          {status.lastError && (
            <p className="error">Last sync failed: {status.lastError}</p>
          )}
          <div className="actions">
            <button
              className="btn"
              disabled={!!busy}
              onClick={() =>
                act('sync', async () => describe(await window.api.syncNow()))
              }
            >
              {busy === 'sync' ? 'Syncing…' : 'Sync now'}
            </button>
            <button
              className="btn ghost"
              disabled={!!busy}
              onClick={() => act('off', () => window.api.disableSync())}
            >
              Turn off
            </button>
          </div>
          <p className="muted small">
            Syncs by itself: when you switch to this window, every minute while
            you use it, right after you leave a chapter, and when the app
            closes. Extensions and repositories are synced too.
          </p>
        </>
      ) : (
        <>
          <h3>Google Drive (recommended)</h3>
          {status.builtInClient && !status.googleSignedIn ? (
            <div className="actions">
              <button
                className="btn"
                disabled={!!busy}
                onClick={() =>
                  act('connect', async () =>
                    describe(await window.api.connectGoogle()),
                  )
                }
              >
                {busy === 'connect'
                  ? 'Finish signing in in your browser…'
                  : 'Sign in with Google and turn on sync'}
              </button>
            </div>
          ) : !status.googleClientId ? (
            <>
              <p className="muted small">
                Paste the <em>Desktop app</em> OAuth client from your Google
                Cloud project (see GOOGLE_SETUP.md). The Android app must use
                the same project.
              </p>
              <form
                className="inline-form"
                onSubmit={e => {
                  e.preventDefault();
                  act('client', () =>
                    window.api.setGoogleClient(clientId, secret),
                  );
                }}
              >
                <input
                  placeholder="Client ID (….apps.googleusercontent.com)"
                  value={clientId}
                  onChange={e => setClientId(e.target.value)}
                />
                <input
                  placeholder="Client secret"
                  value={secret}
                  onChange={e => setSecret(e.target.value)}
                />
                <button className="btn small" disabled={!clientId || !secret}>
                  Save
                </button>
              </form>
            </>
          ) : !status.googleSignedIn ? (
            <div className="actions">
              <button
                className="btn"
                disabled={!!busy}
                onClick={() =>
                  act(
                    'signin',
                    async () =>
                      `Signed in as ${await window.api.googleSignIn()}`,
                  )
                }
              >
                {busy === 'signin'
                  ? 'Waiting for the browser…'
                  : 'Sign in with Google'}
              </button>
              <button
                className="btn ghost small"
                onClick={() =>
                  act('client', () => window.api.setGoogleClient('', ''))
                }
              >
                Change OAuth client
              </button>
            </div>
          ) : (
            <div className="actions">
              <button
                className="btn"
                disabled={!!busy}
                onClick={() =>
                  act('enable', async () =>
                    describe(await window.api.enableSync('drive')),
                  )
                }
              >
                {busy === 'enable'
                  ? 'Syncing…'
                  : `Turn on sync (${status.googleEmail ?? 'Google'})`}
              </button>
              <button
                className="btn ghost small"
                onClick={() => act('signout', () => window.api.googleSignOut())}
              >
                Sign out
              </button>
            </div>
          )}

          <h3>Or a shared folder</h3>
          <p className="muted small">
            Any folder both devices can reach (Syncthing, OneDrive…). Useful for
            testing between two PCs.
          </p>
          <button
            className="btn ghost"
            disabled={!!busy}
            onClick={() =>
              act('folder', async () => {
                const dir = await window.api.chooseSyncFolder();
                if (dir)
                  return describe(await window.api.enableSync('folder', dir));
              })
            }
          >
            Choose folder…
          </button>
        </>
      )}
    </section>
  );
}
