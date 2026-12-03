import { useCallback, useEffect, useMemo, useState } from 'react';
import type { HistoryEntry } from '@shared/types';
import type { Navigate } from '../App';
import { Cover } from '../components';
import { Icon } from '../icons';
import { dayLabel, errorText, useDataChanged, useSettings } from '../state';
import { EmptyState, IconButton, openMenu, PageHeader, SearchBox } from '../ui';

export function HistoryPage({ go }: { go: Navigate }) {
  const { settings } = useSettings();
  const [items, setItems] = useState<HistoryEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const load = useCallback(
    () =>
      window.api
        .getHistory()
        .then(setItems)
        .catch(e => setError(errorText(e))),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);
  useDataChanged(load);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const map = new Map<string, HistoryEntry[]>();
    for (const h of items ?? []) {
      if (q && !h.novelName.toLowerCase().includes(q)) continue;
      const day = dayLabel(h.readTime);
      if (!map.has(day)) map.set(day, []);
      map.get(day)!.push(h);
    }
    return [...map];
  }, [items, query]);

  const resume = (h: HistoryEntry) =>
    go({ name: 'reader', chapterId: h.chapterId, novelId: h.novelId });
  const openNovel = (h: HistoryEntry) =>
    go({ name: 'novel', novelId: h.novelId, pluginId: h.pluginId, path: '' });

  return (
    <div className="page">
      <PageHeader title="History">
        <SearchBox
          value={query}
          onChange={setQuery}
          placeholder="Search history"
        />
      </PageHeader>
      {settings.incognito && (
        <p className="notice">
          <Icon name="incognito" size={18} /> Incognito mode is on: reading
          isn't added to history.
        </p>
      )}
      {error && <p className="error">{error}</p>}
      {items && groups.length === 0 && (
        <EmptyState icon="history" title="Nothing read recently">
          <p className="muted">Chapters you open show up here.</p>
        </EmptyState>
      )}
      {groups.map(([day, list]) => (
        <section key={day} className="day-group">
          <h3 className="day-label">{day}</h3>
          <ul className="rows">
            {list.map(h => (
              <li key={h.chapterId}>
                <div
                  className="row"
                  role="button"
                  tabIndex={0}
                  onClick={() => resume(h)}
                  onKeyDown={e => e.key === 'Enter' && resume(h)}
                  onContextMenu={e =>
                    openMenu(e, [
                      {
                        label: 'Resume',
                        icon: 'play',
                        onClick: () => resume(h),
                      },
                      {
                        label: 'Open novel',
                        icon: 'source',
                        onClick: () => openNovel(h),
                      },
                    ])
                  }
                >
                  <span
                    className="row-cover open-novel"
                    title="Open novel"
                    onClick={e => {
                      e.stopPropagation();
                      openNovel(h);
                    }}
                  >
                    <Cover
                      src={h.cover}
                      pluginId={h.pluginId}
                      alt={h.novelName}
                    />
                  </span>
                  <div className="row-text">
                    <strong
                      className="open-novel"
                      title="Open novel"
                      onClick={e => {
                        e.stopPropagation();
                        openNovel(h);
                      }}
                    >
                      {h.novelName}
                    </strong>
                    <span className="row-sub">
                      {h.chapterName}
                      {h.progress ? ` · ${h.progress}%` : ''}
                    </span>
                    <span className="muted small">
                      {new Date(h.readTime).toLocaleTimeString(undefined, {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <span className="row-actions">
                    <IconButton
                      icon="resume"
                      title="Resume"
                      onClick={e => {
                        e.stopPropagation();
                        resume(h);
                      }}
                    />
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
