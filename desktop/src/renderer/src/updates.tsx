// App updates, extension updates and "continue from another device":
// the status row used in Settings/About and the cards in the corner.
import { useEffect, useState } from 'react';
import type { ContinueHint, UpdateState } from '@shared/types';
import type { Navigate } from './App';
import { Cover } from './components';
import { IconButton, Row } from './ui';
import { errorText, toast } from './state';

export function useUpdateState() {
  const [state, setState] = useState<UpdateState>({ status: 'idle' });
  useEffect(() => {
    window.api.getUpdateState().then(setState);
    return window.api.onUpdateState(setState);
  }, []);
  return state;
}

export function usePluginUpdateCount() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    window.api.getPluginUpdateCount().then(setCount);
    return window.api.onPluginUpdates(setCount);
  }, []);
  return count;
}

export function describeUpdate(s: UpdateState): string {
  switch (s.status) {
    case 'unsupported':
      return 'Only the installed app updates itself';
    case 'checking':
      return 'Checking…';
    case 'none':
      return "You're on the latest version";
    case 'downloading':
      return `Downloading version ${s.version}… ${Math.round(s.percent ?? 0)}%`;
    case 'ready':
      return `Version ${s.version} is ready: restart to install`;
    case 'error':
      return `Couldn't check: ${s.error}`;
    default:
      return 'Checks GitHub for a new version';
  }
}

/** "Check for updates" / "Restart to update" row. */
export function UpdateRow() {
  const state = useUpdateState();
  const ready = state.status === 'ready';
  const busy = state.status === 'checking' || state.status === 'downloading';
  return (
    <Row icon="update" label="App updates" desc={describeUpdate(state)}>
      <button
        className={'btn small' + (ready ? '' : ' ghost')}
        disabled={busy || state.status === 'unsupported'}
        onClick={() =>
          ready
            ? window.api.installUpdate()
            : window.api
                .checkForUpdates()
                .catch(e => toast(errorText(e), 'error'))
        }
      >
        {ready ? 'Restart now' : 'Check now'}
      </button>
    </Row>
  );
}

/** Cards in the bottom corner: an update is ready, continue from the phone. */
export function Notices({ go }: { go: Navigate }) {
  const update = useUpdateState();
  const [updateDismissed, setUpdateDismissed] = useState<string | null>(null);
  const [hint, setHint] = useState<ContinueHint | null>(null);

  useEffect(() => {
    window.api.getContinueHint().then(setHint);
    return window.api.onContinueHint(setHint);
  }, []);

  const showUpdate =
    update.status === 'ready' && updateDismissed !== update.version;
  if (!showUpdate && !hint) return null;

  return (
    <div className="notices">
      {hint && (
        <div className="notice">
          <Cover
            src={hint.cover}
            pluginId={hint.pluginId}
            alt={hint.novelName}
            className="notice-cover"
          />
          <div className="notice-text">
            <div className="notice-title">Continue from your other device</div>
            <div className="notice-desc">
              {hint.novelName}: {hint.chapterName}
              {hint.progress ? ` (${hint.progress}%)` : ''}
            </div>
            <div className="notice-actions">
              <button
                className="btn small"
                onClick={() => {
                  setHint(null);
                  go({
                    name: 'reader',
                    chapterId: hint.chapterId,
                    novelId: hint.novelId,
                  });
                }}
              >
                Continue reading
              </button>
              <button
                className="btn small ghost"
                onClick={() => {
                  setHint(null);
                  go({
                    name: 'novel',
                    novelId: hint.novelId,
                    pluginId: hint.pluginId,
                    path: '',
                  });
                }}
              >
                Open novel
              </button>
            </div>
          </div>
          <IconButton
            icon="close"
            title="Dismiss"
            onClick={() => {
              window.api.dismissContinueHint(hint.chapterId);
              setHint(null);
            }}
          />
        </div>
      )}
      {showUpdate && (
        <div className="notice">
          <div className="notice-text">
            <div className="notice-title">Update ready</div>
            <div className="notice-desc">
              Version {update.version} downloaded. It installs when you close
              the app, or now.
            </div>
            <div className="notice-actions">
              <button
                className="btn small"
                onClick={() => window.api.installUpdate()}
              >
                Restart now
              </button>
            </div>
          </div>
          <IconButton
            icon="close"
            title="Later"
            onClick={() => setUpdateDismissed(update.version ?? '')}
          />
        </div>
      )}
    </div>
  );
}
