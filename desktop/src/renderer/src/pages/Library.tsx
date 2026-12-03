import { useCallback, useEffect, useMemo, useState } from 'react';
import type { LibraryDisplay, LibrarySort } from '@shared/settings';
import type { Category, HistoryEntry, LibraryNovel } from '@shared/types';
import type { Navigate } from '../App';
import { CategoryDialog, NovelCard, nextToRead } from '../components';
import { Icon } from '../icons';
import { errorText, toast, useDataChanged, useSettings } from '../state';
import {
  confirmDialog,
  EmptyState,
  IconButton,
  openMenu,
  PageHeader,
  SearchBox,
  type MenuItem,
} from '../ui';

type Filter = 'unread' | 'started' | 'completed' | 'downloaded';

const SORTS: { value: LibrarySort; label: string }[] = [
  { value: 'alpha', label: 'Alphabetically' },
  { value: 'lastRead', label: 'Last read' },
  { value: 'lastUpdated', label: 'Last updated' },
  { value: 'unread', label: 'Unread count' },
  { value: 'chapters', label: 'Total chapters' },
];

const DISPLAYS: { value: LibraryDisplay; label: string }[] = [
  { value: 'comfortable', label: 'Comfortable grid' },
  { value: 'compact', label: 'Compact grid' },
  { value: 'cover', label: 'Cover only grid' },
  { value: 'list', label: 'List' },
];

export function LibraryPage({ go }: { go: Navigate }) {
  const { settings, update } = useSettings();
  const [novels, setNovels] = useState<LibraryNovel[] | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [lastRead, setLastRead] = useState<HistoryEntry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<number | 'all'>('all');
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<Set<Filter>>(new Set());
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [catDialog, setCatDialog] = useState<number[] | null>(null);

  const load = useCallback(async () => {
    try {
      const [lib, cats, history] = await Promise.all([
        window.api.getLibrary(),
        window.api.getCategories(),
        window.api.getHistory(),
      ]);
      setNovels(lib);
      setCategories(cats);
      setLastRead(history.find(h => lib.some(n => n.id === h.novelId)) ?? null);
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  useDataChanged(load);

  const shown = useMemo(() => {
    if (!novels) return [];
    const q = query.trim().toLowerCase();
    const list = novels.filter(
      n =>
        (category === 'all' || n.categoryIds.includes(category)) &&
        (!q ||
          n.name.toLowerCase().includes(q) ||
          (n.author ?? '').toLowerCase().includes(q)) &&
        (!filters.has('unread') || n.chaptersUnread > 0) &&
        (!filters.has('started') || n.chaptersUnread < n.totalChapters) &&
        (!filters.has('completed') || /complet/i.test(n.status ?? '')) &&
        (!(filters.has('downloaded') || settings.downloadedOnly) ||
          n.chaptersDownloaded > 0),
    );
    const key: Record<LibrarySort, (n: LibraryNovel) => string | number> = {
      alpha: n => n.name.toLowerCase(),
      lastRead: n => n.lastReadAt ?? '',
      lastUpdated: n => n.lastUpdatedAt ?? '',
      unread: n => n.chaptersUnread,
      chapters: n => n.totalChapters,
    };
    const k = key[settings.librarySort];
    // Alphabetical goes A→Z by default; the others newest/most first.
    const desc =
      settings.librarySort === 'alpha'
        ? settings.librarySortDesc
        : !settings.librarySortDesc;
    return [...list].sort((a, b) => {
      const x = k(a);
      const y = k(b);
      const c = x < y ? -1 : x > y ? 1 : 0;
      return desc ? -c : c;
    });
  }, [novels, category, query, filters, settings]);

  if (error) return <p className="error page-pad">{error}</p>;
  if (!novels) return <p className="muted page-pad">Loading…</p>;

  const toggleFilter = (f: Filter) =>
    setFilters(s => {
      const next = new Set(s);
      if (next.has(f)) next.delete(f);
      else next.add(f);
      return next;
    });

  const openNovel = (n: LibraryNovel) =>
    go({ name: 'novel', novelId: n.id, pluginId: n.pluginId, path: n.path });

  const continueNovel = async (n: LibraryNovel) => {
    try {
      const ch = nextToRead(await window.api.getChapters(n.id));
      if (ch) go({ name: 'reader', chapterId: ch.id, novelId: n.id });
      else openNovel(n);
    } catch (e) {
      toast(errorText(e), 'error');
    }
  };

  const markAll = async (ids: number[], read: boolean) => {
    for (const id of ids) {
      const chapters = await window.api.getChapters(id);
      await window.api.markChapters(
        chapters.filter(c => c.unread === read).map(c => c.id),
        read,
      );
    }
    await load();
  };

  const downloadUnread = async (ids: number[]) => {
    for (const id of ids) {
      const n = novels.find(x => x.id === id);
      const chapters = await window.api.getChapters(id);
      const todo = chapters
        .filter(c => c.unread && !c.isDownloaded)
        .map(c => c.id);
      if (todo.length)
        await window.api.queueDownloads(todo, n?.name ?? 'Download');
    }
    toast('Added to the download queue');
  };

  const remove = async (ids: number[]) => {
    const ok = await confirmDialog({
      title:
        ids.length > 1
          ? `Remove ${ids.length} novels?`
          : 'Remove from library?',
      message: 'Reading progress is kept if you add them again.',
      confirmLabel: 'Remove',
      danger: true,
    });
    if (!ok) return;
    for (const id of ids) await window.api.setInLibrary(id, false);
    setSelected(new Set());
    await load();
  };

  const novelMenu = (n: LibraryNovel): MenuItem[] => {
    const ids =
      selected.has(n.id) && selected.size > 1 ? [...selected] : [n.id];
    const many = ids.length > 1;
    return [
      ...(!many
        ? ([
            { label: 'Open', icon: 'source', onClick: () => openNovel(n) },
            {
              label: 'Continue reading',
              icon: 'play',
              onClick: () => continueNovel(n),
            },
            'divider',
          ] as MenuItem[])
        : []),
      {
        label: many ? `Mark ${ids.length} as read` : 'Mark all as read',
        icon: 'checkAll',
        onClick: () => markAll(ids, true),
      },
      {
        label: many ? `Mark ${ids.length} as unread` : 'Mark all as unread',
        icon: 'checkboxOff',
        onClick: () => markAll(ids, false),
      },
      {
        label: 'Download unread chapters',
        icon: 'download',
        onClick: () => downloadUnread(ids),
      },
      {
        label: 'Set categories…',
        icon: 'categories',
        onClick: () => setCatDialog(ids),
      },
      ...(!many
        ? ([
            {
              label: 'Open in browser',
              icon: 'web',
              onClick: () => window.api.openInBrowser(n.pluginId, n.path),
            },
          ] as MenuItem[])
        : []),
      'divider',
      {
        label: many
          ? `Remove ${ids.length} from library`
          : 'Remove from library',
        icon: 'delete',
        danger: true,
        onClick: () => remove(ids),
      },
    ];
  };

  const onCardClick = (n: LibraryNovel, e: React.MouseEvent) => {
    if (e.ctrlKey || e.metaKey || selected.size > 0) {
      setSelected(s => {
        const next = new Set(s);
        if (next.has(n.id)) next.delete(n.id);
        else next.add(n.id);
        return next;
      });
      return;
    }
    openNovel(n);
  };

  const countFor = (id: number | 'all') =>
    id === 'all'
      ? novels.length
      : novels.filter(n => n.categoryIds.includes(id)).length;
  const visibleCats = categories.filter(c => c.id !== 1 || countFor(1) > 0);

  return (
    <div className="page library">
      <PageHeader title="Library">
        <SearchBox
          value={query}
          onChange={setQuery}
          placeholder="Search library (Ctrl+F)"
        />
        <IconButton
          icon="filter"
          title="Filter"
          active={filters.size > 0 || settings.downloadedOnly}
          onClick={e =>
            openMenu(e, [
              ...(
                [
                  ['unread', 'Unread'],
                  ['started', 'Started'],
                  ['completed', 'Completed'],
                  ['downloaded', 'Downloaded'],
                ] as [Filter, string][]
              ).map(([f, label]) => ({
                label,
                icon: filters.has(f)
                  ? ('checkboxOn' as const)
                  : ('checkboxOff' as const),
                onClick: () => toggleFilter(f),
              })),
              'divider',
              {
                label: 'Downloaded only (everywhere)',
                icon: settings.downloadedOnly ? 'checkboxOn' : 'checkboxOff',
                onClick: () =>
                  update({ downloadedOnly: !settings.downloadedOnly }),
              },
            ])
          }
        />
        <IconButton
          icon={settings.librarySortDesc ? 'sortDesc' : 'sortAsc'}
          title="Sort"
          onClick={e =>
            openMenu(e, [
              ...SORTS.map(s => ({
                label: s.label,
                icon:
                  settings.librarySort === s.value
                    ? ('check' as const)
                    : undefined,
                onClick: () =>
                  settings.librarySort === s.value
                    ? update({ librarySortDesc: !settings.librarySortDesc })
                    : update({ librarySort: s.value }),
              })),
              'divider',
              {
                label: settings.librarySortDesc
                  ? 'Reverse order: on'
                  : 'Reverse order: off',
                icon: 'reorder',
                onClick: () =>
                  update({ librarySortDesc: !settings.librarySortDesc }),
              },
            ])
          }
        />
        <IconButton
          icon="grid"
          title="Display"
          onClick={e =>
            openMenu(e, [
              ...DISPLAYS.map(d => ({
                label: d.label,
                icon:
                  settings.libraryDisplay === d.value
                    ? ('check' as const)
                    : undefined,
                onClick: () => update({ libraryDisplay: d.value }),
              })),
              'divider',
              {
                label: 'Bigger covers',
                icon: 'add',
                onClick: () =>
                  update({ coverSize: Math.min(260, settings.coverSize + 20) }),
              },
              {
                label: 'Smaller covers',
                icon: 'down',
                onClick: () =>
                  update({ coverSize: Math.max(90, settings.coverSize - 20) }),
              },
            ])
          }
        />
        <IconButton
          icon="refresh"
          title="Update library (Ctrl+R)"
          onClick={() => {
            window.api.updateLibrary(category === 'all' ? undefined : category);
            toast(
              category === 'all'
                ? 'Updating library…'
                : `Updating ${categories.find(c => c.id === category)?.name}…`,
            );
          }}
        />
      </PageHeader>

      {selected.size > 0 && (
        <div className="selection-bar">
          <span>{selected.size} selected</span>
          <button
            className="btn small ghost"
            onClick={() => setSelected(new Set(shown.map(n => n.id)))}
          >
            Select all
          </button>
          <button
            className="btn small ghost"
            onClick={() => markAll([...selected], true)}
          >
            Mark read
          </button>
          <button
            className="btn small ghost"
            onClick={() => setCatDialog([...selected])}
          >
            Categories
          </button>
          <button
            className="btn small ghost"
            onClick={() => downloadUnread([...selected])}
          >
            Download
          </button>
          <button
            className="btn small ghost danger-text"
            onClick={() => remove([...selected])}
          >
            Remove
          </button>
          <IconButton
            icon="close"
            title="Clear selection"
            onClick={() => setSelected(new Set())}
          />
        </div>
      )}

      {visibleCats.length > 0 && (
        <div className="cat-tabs" role="tablist">
          {(['all', ...visibleCats.map(c => c.id)] as (number | 'all')[]).map(
            id => (
              <button
                key={id}
                role="tab"
                aria-selected={category === id}
                className={'cat-tab' + (category === id ? ' on' : '')}
                onClick={() => setCategory(id)}
                onContextMenu={e =>
                  openMenu(e, [
                    {
                      label: 'Update this category',
                      icon: 'refresh',
                      onClick: () => {
                        window.api.updateLibrary(id === 'all' ? undefined : id);
                        toast('Updating…');
                      },
                    },
                    {
                      label: 'Edit categories…',
                      icon: 'edit',
                      onClick: () => go({ name: 'categories' }),
                    },
                  ])
                }
              >
                {id === 'all' ? 'All' : categories.find(c => c.id === id)?.name}
                {settings.categoryCounts && (
                  <span className="count">{countFor(id)}</span>
                )}
              </button>
            ),
          )}
        </div>
      )}

      {novels.length === 0 ? (
        <EmptyState icon="library" title="Your library is empty">
          <p className="muted">
            Add novels from Browse, or turn on sync / import a backup in
            Settings to bring your phone's library here.
          </p>
          <div className="actions center">
            <button className="btn" onClick={() => go({ name: 'browse' })}>
              Browse sources
            </button>
            <button
              className="btn ghost"
              onClick={() => go({ name: 'settings', section: 'backup' })}
            >
              Sync &amp; backup
            </button>
          </div>
        </EmptyState>
      ) : shown.length === 0 ? (
        <EmptyState icon="search" title="Nothing matches">
          <p className="muted">Try another search, filter or category.</p>
        </EmptyState>
      ) : (
        <div
          className={settings.libraryDisplay === 'list' ? 'novel-list' : 'grid'}
          style={
            { '--cover-w': settings.coverSize + 'px' } as React.CSSProperties
          }
        >
          {shown.map(n => (
            <NovelCard
              key={n.id}
              name={n.name}
              cover={n.cover}
              pluginId={n.pluginId}
              display={settings.libraryDisplay}
              unread={settings.unreadBadge ? n.chaptersUnread : 0}
              downloaded={settings.downloadBadge ? n.chaptersDownloaded : 0}
              subtitle={`${n.chaptersUnread} unread · ${n.totalChapters} chapters · ${n.pluginId}`}
              selected={selected.has(n.id)}
              onClick={e => onCardClick(n, e)}
              onContextMenu={e => openMenu(e, novelMenu(n))}
              onContinue={
                settings.resumeButton ? () => continueNovel(n) : undefined
              }
            />
          ))}
        </div>
      )}

      {settings.resumeButton && lastRead && selected.size === 0 && (
        <button
          className="fab"
          title={`${lastRead.novelName} — ${lastRead.chapterName}`}
          onClick={() =>
            go({
              name: 'reader',
              chapterId: lastRead.chapterId,
              novelId: lastRead.novelId,
            })
          }
        >
          <Icon name="play" size={22} />
          <span>Resume</span>
        </button>
      )}

      {catDialog && (
        <CategoryDialog
          novelIds={catDialog}
          current={
            catDialog.length === 1
              ? novels.find(n => n.id === catDialog[0])?.categoryIds ?? []
              : []
          }
          onClose={changed => {
            setCatDialog(null);
            if (changed) {
              setSelected(new Set());
              load();
            }
          }}
        />
      )}
    </div>
  );
}
