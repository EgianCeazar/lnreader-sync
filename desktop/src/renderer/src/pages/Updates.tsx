import { useCallback, useEffect, useMemo, useState } from 'react';
import type { UpdateEntry } from '@shared/types';
import { useTasks, type Navigate } from '../App';
import { Cover } from '../components';
import { Icon } from '../icons';
import {
  dayLabel,
  errorText,
  formatDate,
  toast,
  useDataChanged,
  useSettings,
} from '../state';
import {
  confirmDialog,
  EmptyState,
  IconButton,
  openMenu,
  PageHeader,
  Progress,
  SearchBox,
} from '../ui';

export function UpdatesPage({ go }: { go: Navigate }) {
  const { settings } = useSettings();
  const [items, setItems] = useState<UpdateEntry[] | null>(null);
  const [query, setQuery] = useState('');
  const tasks = useTasks();
  const running = tasks.find(
    t => t.kind === 'update' && t.status === 'running',
  );

  const load = useCallback(
    () =>
      window.api
        .getUpdates()
        .then(setItems)
        .catch(e => toast(errorText(e), 'error')),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);
  useDataChanged(load);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const map = new Map<string, UpdateEntry[]>();
    for (const u of items ?? []) {
      if (settings.downloadedOnly && !u.isDownloaded) continue;
      if (
        q &&
        !u.novelName.toLowerCase().includes(q) &&
        !u.chapterName.toLowerCase().includes(q)
      )
        continue;
      const day = dayLabel(u.updatedTime);
      if (!map.has(day)) map.set(day, []);
      map.get(day)!.push(u);
    }
    return [...map];
  }, [items, query, settings.downloadedOnly]);

  const mark = async (ids: number[], read: boolean) => {
    await window.api.markChapters(ids, read);
    load();
  };

  const unreadIds = (items ?? []).filter(u => u.unread).map(u => u.chapterId);

  return (
    <div className="page">
      <PageHeader title="Updates">
        <SearchBox
          value={query}
          onChange={setQuery}
          placeholder="Search updates"
        />
        <IconButton
          icon="refresh"
          title="Update library (Ctrl+R)"
          disabled={!!running}
          onClick={() => {
            window.api.updateLibrary();
            toast('Updating library…');
          }}
        />
        <IconButton
          icon="menu"
          title="More"
          onClick={e =>
            openMenu(e, [
              {
                label: 'Mark all as read',
                icon: 'checkAll',
                disabled: unreadIds.length === 0,
                onClick: () => mark(unreadIds, true),
              },
              {
                label: 'Download all unread',
                icon: 'download',
                onClick: () => {
                  const ids = (items ?? [])
                    .filter(u => u.unread && !u.isDownloaded)
                    .map(u => u.chapterId);
                  if (ids.length) {
                    window.api.queueDownloads(ids, 'Updates');
                    toast(`Downloading ${ids.length} chapters`);
                  }
                },
              },
              'divider',
              {
                label: 'Clear updates list',
                icon: 'delete',
                danger: true,
                onClick: async () => {
                  if (
                    await confirmDialog({
                      title: 'Clear the updates list?',
                      message:
                        'Chapters stay in their novels; only this list is emptied.',
                      confirmLabel: 'Clear',
                    })
                  ) {
                    await window.api.clearUpdates();
                    load();
                  }
                },
              },
            ])
          }
        />
      </PageHeader>

      {running && (
        <div className="task-inline">
          <span>
            {running.title}: {running.done}/{running.total}
            {running.detail ? ` · ${running.detail}` : ''}
          </span>
          <Progress value={running.done} max={running.total} />
        </div>
      )}
      {settings.lastLibraryUpdate && !running && (
        <p className="muted small page-note">
          Library last updated{' '}
          {formatDate(settings.lastLibraryUpdate, 'relative')}
        </p>
      )}

      {items && groups.length === 0 && (
        <EmptyState icon="updates" title="No recent updates">
          <p className="muted">
            Update your library to check your novels for new chapters.
          </p>
          <button
            className="btn"
            onClick={() => {
              window.api.updateLibrary();
              toast('Updating library…');
            }}
          >
            Update library
          </button>
        </EmptyState>
      )}

      {groups.map(([day, list]) => (
        <section key={day} className="day-group">
          <h3 className="day-label">{day}</h3>
          <ul className="rows">
            {list.map(u => (
              <li key={u.chapterId}>
                <div
                  className={'row' + (u.unread ? '' : ' read')}
                  role="button"
                  tabIndex={0}
                  onClick={() =>
                    go({
                      name: 'reader',
                      chapterId: u.chapterId,
                      novelId: u.novelId,
                    })
                  }
                  onKeyDown={e => {
                    if (e.key === 'Enter')
                      go({
                        name: 'reader',
                        chapterId: u.chapterId,
                        novelId: u.novelId,
                      });
                  }}
                  onContextMenu={e =>
                    openMenu(e, [
                      {
                        label: u.unread ? 'Mark as read' : 'Mark as unread',
                        icon: u.unread ? 'check' : 'checkboxOff',
                        onClick: () => mark([u.chapterId], u.unread),
                      },
                      {
                        label: 'Download',
                        icon: 'download',
                        disabled: u.isDownloaded,
                        onClick: () => {
                          window.api.queueDownloads([u.chapterId], u.novelName);
                        },
                      },
                      {
                        label: 'Open novel',
                        icon: 'source',
                        onClick: () =>
                          go({
                            name: 'novel',
                            novelId: u.novelId,
                            pluginId: u.pluginId,
                            path: u.path,
                          }),
                      },
                    ])
                  }
                >
                  <span
                    className="row-cover"
                    onClick={e => {
                      e.stopPropagation();
                      go({
                        name: 'novel',
                        novelId: u.novelId,
                        pluginId: u.pluginId,
                        path: u.path,
                      });
                    }}
                    title="Open novel"
                  >
                    <Cover
                      src={u.cover}
                      pluginId={u.pluginId}
                      alt={u.novelName}
                    />
                  </span>
                  <div className="row-text">
                    <strong>{u.novelName}</strong>
                    <span className="row-sub">
                      {u.bookmark && (
                        <Icon name="bookmark" size={14} className="accent" />
                      )}
                      {u.chapterName}
                    </span>
                  </div>
                  <span className="row-actions">
                    {u.isDownloaded ? (
                      <Icon
                        name="check"
                        size={18}
                        title="Downloaded"
                        className="muted"
                      />
                    ) : (
                      <IconButton
                        icon="download"
                        title="Download"
                        onClick={e => {
                          e.stopPropagation();
                          window.api.queueDownloads([u.chapterId], u.novelName);
                          toast('Downloading…');
                        }}
                      />
                    )}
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
