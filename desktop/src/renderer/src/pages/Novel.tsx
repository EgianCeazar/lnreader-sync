import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Chapter, Novel } from '@shared/types';
import type { Navigate } from '../App';
import { CategoryDialog, Cover, nextToRead } from '../components';
import { Icon } from '../icons';
import {
  errorText,
  formatDate,
  toast,
  useDataChanged,
  useSettings,
} from '../state';
import {
  IconButton,
  openMenu,
  PageHeader,
  SearchBox,
  type MenuItem,
} from '../ui';

type ChapterFilter = 'unread' | 'downloaded' | 'bookmarked';

export function NovelPage(props: {
  novelId?: number;
  pluginId: string;
  path: string;
  go: Navigate;
  back?: () => void;
}) {
  const { go } = props;
  const { settings, update } = useSettings();
  const [novel, setNovel] = useState<Novel | null>(null);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [novelCats, setNovelCats] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>('Loading…');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<Set<ChapterFilter>>(new Set());
  const [showCats, setShowCats] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const lastClicked = useRef<number | null>(null);
  const jumped = useRef(false);
  const desc = settings.chapterSortDesc;

  const loadChapters = useCallback(
    async (id: number) => setChapters(await window.api.getChapters(id)),
    [],
  );
  const loadCats = useCallback(async (id: number) => {
    const lib = await window.api.getLibrary();
    setNovelCats(lib.find(n => n.id === id)?.categoryIds ?? []);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        // Library novels open from the database; others are fetched once.
        let n = props.novelId ? await window.api.getNovel(props.novelId) : null;
        if (!n) n = await window.api.openNovel(props.pluginId, props.path);
        setNovel(n);
        await loadChapters(n.id);
        await loadCats(n.id);
        setStatus(null);
        // Novels that arrived through sync only have the chapters read
        // elsewhere: fetch the full details once.
        if (!n.summary && !n.author && !n.genres) {
          setStatus('Fetching novel details…');
          const full = await window.api.refreshNovel(n.id);
          setNovel(full);
          await loadChapters(n.id);
          setStatus(null);
        }
      } catch (e) {
        setError(errorText(e));
        setStatus(null);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useDataChanged(() => {
    if (novel) loadChapters(novel.id);
  });

  // Tick chapters off one by one while a download batch is running.
  useEffect(
    () =>
      window.api.onChaptersDownloaded(ids => {
        const done = new Set(ids);
        setChapters(list =>
          list.some(c => done.has(c.id) && !c.isDownloaded)
            ? list.map(c => (done.has(c.id) ? { ...c, isDownloaded: true } : c))
            : list,
        );
      }),
    [],
  );

  const run = async (label: string, fn: () => Promise<unknown>) => {
    setStatus(label);
    try {
      await fn();
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setStatus(null);
    }
  };

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = chapters.filter(
      c =>
        (!q || c.name.toLowerCase().includes(q)) &&
        (!filters.has('unread') || c.unread) &&
        (!(filters.has('downloaded') || settings.downloadedOnly) ||
          c.isDownloaded) &&
        (!filters.has('bookmarked') || c.bookmark),
    );
    return desc ? [...list].reverse() : list;
  }, [chapters, desc, query, filters, settings.downloadedOnly]);

  const next = nextToRead(chapters);

  // Scroll to the chapter "Continue" would open.
  useEffect(() => {
    if (jumped.current || !settings.jumpToLastRead || !next || !chapters.length)
      return;
    jumped.current = true;
    // Nothing started yet: stay at the top so the title and buttons show.
    if (!chapters.some(c => !c.unread || (c.progress ?? 0) > 0)) return;
    requestAnimationFrame(() =>
      document
        .getElementById(`ch-${next.id}`)
        ?.scrollIntoView({ block: 'center' }),
    );
  }, [chapters, next, settings.jumpToLastRead]);

  // Rows only re-render when their own chapter changes; the handlers they
  // call are read from a ref so they stay the same object between renders.
  // (Hooks: must stay above the early return below.)
  const latest = useRef<{
    onRowClick: (c: Chapter, e: React.MouseEvent) => void;
    chapterMenu: (c: Chapter) => MenuItem[];
    download: (ids: number[]) => void;
    deleteDownloads: (ids: number[]) => void;
  } | null>(null);
  const rowActions = useMemo<RowActions>(
    () => ({
      click: (c, e) => latest.current?.onRowClick(c, e),
      menu: (c, e) => {
        if (latest.current) openMenu(e, latest.current.chapterMenu(c));
      },
      toggle: c => {
        lastClicked.current = c.id;
        setSelected(s => {
          const n = new Set(s);
          if (n.has(c.id)) n.delete(c.id);
          else n.add(c.id);
          return n;
        });
      },
      download: c => latest.current?.download([c.id]),
      remove: c => latest.current?.deleteDownloads([c.id]),
    }),
    [],
  );

  if (!novel) {
    return (
      <div className="page">
        <PageHeader title="" back={props.back} />
        {status && <p className="muted">{status}</p>}
        {error && (
          <div className="error-box">
            <p>{error}</p>
            <button
              className="btn small"
              onClick={() =>
                window.api.openInBrowser(props.pluginId, props.path)
              }
            >
              Open in browser
            </button>
          </div>
        )}
      </div>
    );
  }

  const started = chapters.some(c => !c.unread || c.progress);
  const unreadCount = chapters.filter(c => c.unread).length;
  const read = (c: Chapter) =>
    go({ name: 'reader', chapterId: c.id, novelId: novel.id });

  const mark = (ids: number[], isRead: boolean) =>
    run('Saving…', async () => {
      await window.api.markChapters(ids, isRead);
      await loadChapters(novel.id);
      setSelected(new Set());
    });
  const markPrevious = (c: Chapter) => {
    const i = chapters.findIndex(x => x.id === c.id);
    const ids = chapters
      .slice(0, i)
      .filter(x => x.unread)
      .map(x => x.id);
    if (ids.length) mark(ids, true);
  };
  const download = (ids: number[]) => {
    const todo = ids.filter(
      id => !chapters.find(c => c.id === id)?.isDownloaded,
    );
    if (!todo.length) return;
    window.api.queueDownloads(todo, novel.name);
    toast(`Downloading ${todo.length} chapter${todo.length > 1 ? 's' : ''}`);
    setSelected(new Set());
  };
  const deleteDownloads = (ids: number[]) =>
    run('Deleting…', async () => {
      await window.api.deleteDownloads(ids);
      await loadChapters(novel.id);
      setSelected(new Set());
    });
  const toggleBookmarks = (ids: number[]) =>
    run('Saving…', async () => {
      for (const id of ids) await window.api.toggleBookmark(id);
      await loadChapters(novel.id);
      setSelected(new Set());
    });

  const chapterMenu = (c: Chapter): MenuItem[] => {
    const ids =
      selected.has(c.id) && selected.size > 1 ? [...selected] : [c.id];
    const many = ids.length > 1;
    const target = many ? `${ids.length} chapters` : '';
    return [
      ...(!many
        ? ([
            { label: 'Read', icon: 'play', onClick: () => read(c) },
            'divider',
          ] as MenuItem[])
        : []),
      {
        label: many
          ? `Mark ${target} as read`
          : c.unread
          ? 'Mark as read'
          : 'Mark as unread',
        icon: 'check',
        onClick: () => mark(ids, many ? true : c.unread),
      },
      ...(many
        ? ([
            {
              label: `Mark ${target} as unread`,
              icon: 'checkboxOff',
              onClick: () => mark(ids, false),
            },
          ] as MenuItem[])
        : ([
            {
              label: 'Mark previous as read',
              icon: 'checkAll',
              onClick: () => markPrevious(c),
            },
          ] as MenuItem[])),
      {
        label: many
          ? `Bookmark ${target}`
          : c.bookmark
          ? 'Remove bookmark'
          : 'Bookmark',
        icon: c.bookmark && !many ? 'bookmarkOutline' : 'bookmark',
        onClick: () => toggleBookmarks(ids),
      },
      'divider',
      {
        label: many ? `Download ${target}` : 'Download',
        icon: 'download',
        disabled: !many && c.isDownloaded,
        onClick: () => download(ids),
      },
      {
        label: many ? `Delete downloads` : 'Delete download',
        icon: 'delete',
        disabled: !many && !c.isDownloaded,
        onClick: () => deleteDownloads(ids),
      },
    ];
  };

  const onRowClick = (c: Chapter, e: React.MouseEvent) => {
    if (e.shiftKey && lastClicked.current !== null) {
      const a = visible.findIndex(x => x.id === lastClicked.current);
      const b = visible.findIndex(x => x.id === c.id);
      const [from, to] = a < b ? [a, b] : [b, a];
      setSelected(s => {
        const next = new Set(s);
        for (const x of visible.slice(from, to + 1)) next.add(x.id);
        return next;
      });
      return;
    }
    if (e.ctrlKey || e.metaKey || selected.size > 0) {
      lastClicked.current = c.id;
      setSelected(s => {
        const next = new Set(s);
        if (next.has(c.id)) next.delete(c.id);
        else next.add(c.id);
        return next;
      });
      return;
    }
    read(c);
  };

  const ids = [...selected];

  latest.current = { onRowClick, chapterMenu, download, deleteDownloads };

  return (
    <div className="page novel">
      <PageHeader title={novel.name} back={props.back}>
        <IconButton
          icon="refresh"
          title="Check for new chapters"
          disabled={!!status}
          onClick={() =>
            run('Checking for new chapters…', async () => {
              setNovel(await window.api.refreshNovel(novel.id));
              await loadChapters(novel.id);
            })
          }
        />
        <IconButton
          icon="web"
          title="Open in browser"
          onClick={() => window.api.openInBrowser(novel.pluginId, novel.path)}
        />
        <IconButton
          icon="menu"
          title="More"
          onClick={e =>
            openMenu(e, [
              {
                label: 'Download all unread',
                icon: 'download',
                onClick: () =>
                  download(chapters.filter(c => c.unread).map(c => c.id)),
              },
              {
                label: 'Download next 10',
                icon: 'download',
                onClick: () => {
                  const i = next ? chapters.indexOf(next) : 0;
                  download(chapters.slice(i, i + 10).map(c => c.id));
                },
              },
              {
                label: 'Delete all downloads',
                icon: 'delete',
                onClick: () =>
                  run('Deleting…', async () => {
                    await window.api.deleteNovelDownloads(novel.id);
                    await loadChapters(novel.id);
                  }),
              },
              'divider',
              {
                label: 'Mark all as read',
                icon: 'checkAll',
                onClick: () =>
                  mark(
                    chapters.filter(c => c.unread).map(c => c.id),
                    true,
                  ),
              },
              {
                label: 'Mark all as unread',
                icon: 'checkboxOff',
                onClick: () =>
                  mark(
                    chapters.filter(c => !c.unread).map(c => c.id),
                    false,
                  ),
              },
            ])
          }
        />
      </PageHeader>

      <section className="novel-head">
        <Cover src={novel.cover} pluginId={novel.pluginId} alt={novel.name} />
        <div className="novel-info">
          <p className="novel-meta">
            {novel.author && (
              <span>
                <Icon name="edit" size={16} /> {novel.author}
              </span>
            )}
            {novel.status && (
              <span>
                <Icon name="clock" size={16} /> {novel.status}
              </span>
            )}
            <span>
              <Icon name="source" size={16} /> {novel.pluginId}
            </span>
          </p>
          <div className="actions">
            {next && (
              <button className="btn" onClick={() => read(next)}>
                <Icon name="play" size={18} />
                {started ? 'Continue' : 'Start reading'}
                <span className="btn-sub">{next.name}</span>
              </button>
            )}
            <button
              className={'btn ' + (novel.inLibrary ? 'tonal' : '')}
              onClick={() =>
                run('Saving…', async () => {
                  await window.api.setInLibrary(novel.id, !novel.inLibrary);
                  setNovel({ ...novel, inLibrary: !novel.inLibrary });
                  await loadCats(novel.id);
                })
              }
            >
              <Icon name={novel.inLibrary ? 'check' : 'add'} size={18} />
              {novel.inLibrary ? 'In library' : 'Add to library'}
            </button>
            {novel.inLibrary && (
              <button className="btn ghost" onClick={() => setShowCats(true)}>
                <Icon name="categories" size={18} /> Categories
              </button>
            )}
          </div>
          {novel.genres && (
            <div className="genres">
              {novel.genres.split(/,\s*/).map(g => (
                <span key={g} className="genre">
                  {g}
                </span>
              ))}
            </div>
          )}
          {novel.summary && (
            <div className={'summary' + (summaryOpen ? ' open' : '')}>
              <p>{novel.summary}</p>
              <button className="link" onClick={() => setSummaryOpen(o => !o)}>
                {summaryOpen ? 'Show less' : 'Show more'}
              </button>
            </div>
          )}
        </div>
      </section>

      {status && <p className="muted">{status}</p>}
      {error && <p className="error">{error}</p>}

      <section className="chapters">
        <div className="toolbar">
          <strong>
            {chapters.length} chapters
            {unreadCount ? (
              <span className="muted"> · {unreadCount} unread</span>
            ) : null}
          </strong>
          <SearchBox
            value={query}
            onChange={setQuery}
            placeholder="Search chapters"
          />
          <IconButton
            icon="filter"
            title="Filter"
            active={filters.size > 0}
            onClick={e =>
              openMenu(
                e,
                (
                  [
                    ['unread', 'Unread'],
                    ['downloaded', 'Downloaded'],
                    ['bookmarked', 'Bookmarked'],
                  ] as [ChapterFilter, string][]
                ).map(([f, label]) => ({
                  label,
                  icon: filters.has(f)
                    ? ('checkboxOn' as const)
                    : ('checkboxOff' as const),
                  onClick: () =>
                    setFilters(s => {
                      const n = new Set(s);
                      if (n.has(f)) n.delete(f);
                      else n.add(f);
                      return n;
                    }),
                })),
              )
            }
          />
          <IconButton
            icon={desc ? 'sortDesc' : 'sortAsc'}
            title={desc ? 'Newest first' : 'Oldest first'}
            onClick={() => update({ chapterSortDesc: !desc })}
          />
          <IconButton
            icon="checkAll"
            title="Select all"
            onClick={() => setSelected(new Set(visible.map(c => c.id)))}
          />
        </div>

        {selected.size > 0 && (
          <div className="selection-bar">
            <span>{selected.size} selected</span>
            <button className="btn small ghost" onClick={() => mark(ids, true)}>
              Mark read
            </button>
            <button
              className="btn small ghost"
              onClick={() => mark(ids, false)}
            >
              Mark unread
            </button>
            <button
              className="btn small ghost"
              onClick={() => toggleBookmarks(ids)}
            >
              Bookmark
            </button>
            <button className="btn small ghost" onClick={() => download(ids)}>
              Download
            </button>
            <button
              className="btn small ghost"
              onClick={() => deleteDownloads(ids)}
            >
              Delete download
            </button>
            <IconButton
              icon="close"
              title="Clear selection"
              onClick={() => setSelected(new Set())}
            />
          </div>
        )}

        <ul className="chapter-list">
          {visible.map(c => (
            <ChapterRow
              key={c.id}
              c={c}
              selected={selected.has(c.id)}
              isNext={next?.id === c.id}
              dateFormat={settings.dateFormat}
              actions={rowActions}
            />
          ))}
        </ul>
      </section>

      {showCats && (
        <CategoryDialog
          novelIds={[novel.id]}
          current={novelCats}
          onClose={changed => {
            setShowCats(false);
            if (changed) loadCats(novel.id);
          }}
        />
      )}
    </div>
  );
}

interface RowActions {
  click(c: Chapter, e: React.MouseEvent): void;
  menu(c: Chapter, e: React.MouseEvent): void;
  toggle(c: Chapter): void;
  download(c: Chapter): void;
  remove(c: Chapter): void;
}

const ChapterRow = memo(function ChapterRow({
  c,
  selected,
  isNext,
  dateFormat,
  actions,
}: {
  c: Chapter;
  selected: boolean;
  isNext: boolean;
  dateFormat: Parameters<typeof formatDate>[1];
  actions: RowActions;
}) {
  return (
    <li
      id={`ch-${c.id}`}
      className={
        (c.unread ? '' : 'read') +
        (selected ? ' selected' : '') +
        (isNext ? ' next' : '')
      }
      onClick={e => actions.click(c, e)}
      onContextMenu={e => actions.menu(c, e)}
    >
      <span
        className="ch-check"
        onClick={e => {
          e.stopPropagation();
          actions.toggle(c);
        }}
      >
        <Icon name={selected ? 'checkboxOn' : 'checkboxOff'} size={18} />
      </span>
      <div className="ch-text">
        <span className="ch-name">
          {c.bookmark && <Icon name="bookmark" size={16} className="accent" />}
          {c.name}
        </span>
        <span className="muted small">
          {[
            c.releaseTime
              ? formatDate(c.releaseTime, dateFormat) || c.releaseTime
              : // Many sources don't give dates: show what the app knows.
              c.updatedTime
              ? `Found ${formatDate(c.updatedTime, dateFormat)}`
              : null,
            c.readTime && !c.unread
              ? `Read ${formatDate(c.readTime, dateFormat)}`
              : null,
            c.unread && c.progress ? `${c.progress}% read` : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </div>
      <span className="ch-actions">
        {c.isDownloaded ? (
          <IconButton
            icon="check"
            title="Downloaded (click to delete the download)"
            size={18}
            onClick={e => {
              e.stopPropagation();
              actions.remove(c);
            }}
          />
        ) : (
          <IconButton
            icon="download"
            title="Download"
            size={18}
            onClick={e => {
              e.stopPropagation();
              actions.download(c);
            }}
          />
        )}
      </span>
    </li>
  );
});
