import { useEffect, useState } from 'react';
import type { SyncStatus } from '@shared/types';

/** First launch: offer sync once. Only shown when the build has a Google client. */
export function SyncPrompt() {
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    window.api
      .getSyncStatus()
      .then(setStatus)
      .catch(() => {});
  }, []);

  if (
    !status ||
    status.enabled ||
    status.promptDismissed ||
    !status.builtInClient
  )
    return null;

  const close = () => {
    window.api.dismissSyncPrompt().catch(() => {});
    setStatus({ ...status, promptDismissed: true });
  };
  const connect = async () => {
    setBusy(true);
    setError(null);
    try {
      await window.api.connectGoogle();
      setStatus({ ...status, enabled: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <h2>Keep your phone and PC in step</h2>
        <p>
          Sign in with Google and your library, read chapters, reading progress,
          bookmarks and extensions follow you between LNReader on this PC and on
          your Android phone. Sign in with the same account on the phone.
        </p>
        <p className="muted small">
          Data is stored in a hidden app folder in your own Google Drive.
          Nothing else in your Drive is visible to the app.
        </p>
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button className="btn" disabled={busy} onClick={connect}>
            {busy
              ? 'Finish signing in in your browser…'
              : 'Sign in with Google'}
          </button>
          <button className="btn ghost" disabled={busy} onClick={close}>
            Not now
          </button>
        </div>
        <p className="muted small">You can turn it on later in Settings.</p>
      </div>
    </div>
  );
}
