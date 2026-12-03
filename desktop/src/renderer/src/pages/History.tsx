import type { Navigate } from '../App';
import { Cover } from '../components';
import { timeAgo, useAsync } from '../util';

export function HistoryPage({ go }: { go: Navigate }) {
  const h = useAsync(() => window.api.getHistory(), []);
  return (
    <div>
      <header className="page-header">
        <h1>History</h1>
      </header>
      {h.error && <p className="error">{h.error}</p>}
      {h.data?.length === 0 && <p className="muted">Nothing read yet.</p>}
      <ul className="history">
        {h.data?.map(e => (
          <li key={e.chapterId}>
            <button
              className="row"
              onClick={() =>
                go({
                  name: 'reader',
                  chapterId: e.chapterId,
                  novelId: e.novelId,
                })
              }
            >
              <Cover src={e.cover} pluginId={e.pluginId} alt={e.novelName} />
              <div className="row-text">
                <strong>{e.novelName}</strong>
                <span>
                  {e.chapterName}
                  {e.progress ? ` · ${e.progress}%` : ''}
                </span>
                <span className="muted">{timeAgo(e.readTime)}</span>
              </div>
              <span className="row-action">Resume →</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
