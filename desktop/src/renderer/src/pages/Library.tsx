import { useState } from 'react';
import type { Navigate } from '../App';
import { NovelCard } from '../components';
import { useAsync } from '../util';

export function LibraryPage({ go }: { go: Navigate }) {
  const lib = useAsync(
    () => Promise.all([window.api.getLibrary(), window.api.getCategories()]),
    [],
  );
  const [category, setCategory] = useState<number | 'all'>('all');
  const [query, setQuery] = useState('');
  const [unreadOnly, setUnreadOnly] = useState(false);

  if (lib.loading && !lib.data) return <p className="muted">Loading…</p>;
  if (lib.error) return <p className="error">{lib.error}</p>;
  const [novels, categories] = lib.data!;

  const shown = novels.filter(
    n =>
      (category === 'all' || n.categoryIds.includes(category)) &&
      (!unreadOnly || n.chaptersUnread > 0) &&
      n.name.toLowerCase().includes(query.toLowerCase()),
  );

  return (
    <div>
      <header className="page-header">
        <h1>Library</h1>
        <input
          className="search"
          placeholder="Filter library…"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
        <label className="check">
          <input
            type="checkbox"
            checked={unreadOnly}
            onChange={e => setUnreadOnly(e.target.checked)}
          />{' '}
          Unread only
        </label>
      </header>
      <div className="chips">
        <button
          className={'chip' + (category === 'all' ? ' on' : '')}
          onClick={() => setCategory('all')}
        >
          All <span className="count">{novels.length}</span>
        </button>
        {categories.map(c => {
          const count = novels.filter(n => n.categoryIds.includes(c.id)).length;
          if (!count && c.id === 1) return null;
          return (
            <button
              key={c.id}
              className={'chip' + (category === c.id ? ' on' : '')}
              onClick={() => setCategory(c.id)}
            >
              {c.name} <span className="count">{count}</span>
            </button>
          );
        })}
      </div>
      {novels.length === 0 ? (
        <div className="empty">
          <p>Your library is empty.</p>
          <p className="muted">
            Import a backup from LNReader on your phone (Settings → Import
            backup), or find novels in Browse.
          </p>
        </div>
      ) : (
        <div className="grid">
          {shown.map(n => (
            <NovelCard
              key={n.id}
              name={n.name}
              cover={n.cover}
              pluginId={n.pluginId}
              badge={n.chaptersUnread || undefined}
              onClick={() =>
                go({
                  name: 'novel',
                  novelId: n.id,
                  pluginId: n.pluginId,
                  path: n.path,
                })
              }
            />
          ))}
        </div>
      )}
    </div>
  );
}
