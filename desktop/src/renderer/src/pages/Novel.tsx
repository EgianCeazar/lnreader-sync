import { useEffect, useMemo, useState } from 'react';
import type { Category, Chapter, Novel } from '@shared/types';
import type { Navigate } from '../App';
import { Cover } from '../components';

export function NovelPage(props: {
  novelId?: number;
  pluginId: string;
  path: string;
  go: Navigate;
}) {
  const { go } = props;
  const [novel, setNovel] = useState<Novel | null>(null);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [novelCats, setNovelCats] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>('Loading…');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [descending, setDescending] = useState(false);
  const [filter, setFilter] = useState('');
  const [showCats, setShowCats] = useState(false);

  const loadChapters = async (id: number) =>
    setChapters(await window.api.getChapters(id));

  const loadCats = async (id: number) => {
    const [cats, lib] = await Promise.all([
      window.api.getCategories(),
      window.api.getLibrary(),
    ]);
    setCategories(cats);
    setNovelCats(lib.find(n => n.id === id)?.categoryIds ?? []);
  };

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
        setError(e instanceof Error ? e.message : String(e));
        setStatus(null);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const run = async (label: string, fn: () => Promise<unknown>) => {
    setStatus(label);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setStatus(null);
    }
  };

  const visible = useMemo(() => {
    const list = chapters.filter(c =>
      c.name.toLowerCase().includes(filter.toLowerCase()),
    );
    return descending ? [...list].reverse() : list;
  }, [chapters, descending, filter]);

  if (!novel) {
    return (
      <div>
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

  const nextToRead =
    chapters.find(c => c.unread) ?? chapters[chapters.length - 1];
  const started = chapters.some(c => !c.unread || c.progress);
  const unreadCount = chapters.filter(c => c.unread).length;
  const ids = [...selected];

  const toggleSelect = (id: number, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelected(s => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="novel">
      <section className="novel-head">
        <Cover src={novel.cover} pluginId={novel.pluginId} alt={novel.name} />
        <div className="novel-info">
          <h1>{novel.name}</h1>
          <p className="muted">
            {[novel.author, novel.status, novel.pluginId]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {novel.genres && (
            <div className="genres">
              {novel.genres.split(/,\s*/).map(g => (
                <span key={g} className="genre">
                  {g}
                </span>
              ))}
            </div>
          )}
          <div className="actions">
            {nextToRead && (
              <button
                className="btn"
                onClick={() =>
                  go({
                    name: 'reader',
                    chapterId: nextToRead.id,
                    novelId: novel.id,
                  })
                }
              >
                {started ? 'Continue' : 'Start reading'}: {nextToRead.name}
              </button>
            )}
            <button
              className={'btn ' + (novel.inLibrary ? 'ghost' : '')}
              onClick={() =>
                run('Saving…', async () => {
                  await window.api.setInLibrary(novel.id, !novel.inLibrary);
                  setNovel({ ...novel, inLibrary: !novel.inLibrary });
                  await loadCats(novel.id);
                })
              }
            >
              {novel.inLibrary ? '✓ In library' : '+ Add to library'}
            </button>
            {novel.inLibrary && (
              <button
                className="btn ghost"
                onClick={() => setShowCats(s => !s)}
              >
                Categories
              </button>
            )}
            <button
              className="btn ghost"
              onClick={() =>
                run('Checking for new chapters…', async () => {
                  setNovel(await window.api.refreshNovel(novel.id));
                  await loadChapters(novel.id);
                })
              }
            >
              ↻ Refresh
            </button>
            <button
              className="btn ghost"
              onClick={() =>
                window.api.openInBrowser(novel.pluginId, novel.path)
              }
            >
              Open in browser
            </button>
          </div>
          {showCats && (
            <div className="cat-picker">
              {categories.map(c => (
                <label key={c.id} className="check">
                  <input
                    type="checkbox"
                    checked={novelCats.includes(c.id)}
                    onChange={async e => {
                      const next = e.target.checked
                        ? [...novelCats, c.id]
                        : novelCats.filter(x => x !== c.id);
                      await window.api.setNovelCategories(novel.id, next);
                      await loadCats(novel.id);
                    }}
                  />
                  {c.name}
                </label>
              ))}
            </div>
          )}
          {novel.summary && <p className="summary">{novel.summary}</p>}
        </div>
      </section>

      {status && <p className="muted">{status}</p>}
      {error && <p className="error">{error}</p>}

      <section className="chapters">
        <div className="toolbar">
          <strong>
            {chapters.length} chapters · {unreadCount} unread
          </strong>
          <input
            className="search"
            placeholder="Filter chapters…"
            value={filter}
            onChange={e => setFilter(e.target.value)}
          />
          <button
            className="btn small ghost"
            onClick={() => setDescending(d => !d)}
          >
            {descending ? 'Newest first' : 'Oldest first'}
          </button>
          {selected.size > 0 ? (
            <>
              <span className="muted">{selected.size} selected</span>
              <button
                className="btn small"
                onClick={() =>
                  run('Saving…', async () => {
                    await window.api.markChapters(ids, true);
                    await loadChapters(novel.id);
                    setSelected(new Set());
                  })
                }
              >
                Mark read
              </button>
              <button
                className="btn small ghost"
                onClick={() =>
                  run('Saving…', async () => {
                    await window.api.markChapters(ids, false);
                    await loadChapters(novel.id);
                    setSelected(new Set());
                  })
                }
              >
                Mark unread
              </button>
              <button
                className="btn small ghost"
                onClick={() =>
                  run(`Downloading ${ids.length} chapters…`, async () => {
                    const r = await window.api.downloadChapters(ids);
                    await loadChapters(novel.id);
                    setSelected(new Set());
                    if (r.failed)
                      setError(`${r.failed} chapter(s) failed to download.`);
                  })
                }
              >
                Download
              </button>
              <button
                className="btn small ghost"
                onClick={() => setSelected(new Set())}
              >
                Clear
              </button>
            </>
          ) : (
            <button
              className="btn small ghost"
              onClick={() => setSelected(new Set(visible.map(c => c.id)))}
            >
              Select all
            </button>
          )}
        </div>
        <ul className="chapter-list">
          {visible.map(c => (
            <li
              key={c.id}
              className={
                (c.unread ? '' : 'read') +
                (selected.has(c.id) ? ' selected' : '')
              }
              onClick={() =>
                go({ name: 'reader', chapterId: c.id, novelId: novel.id })
              }
            >
              <input
                type="checkbox"
                checked={selected.has(c.id)}
                onClick={e => toggleSelect(c.id, e)}
                readOnly
              />
              <div className="ch-text">
                <span className="ch-name">
                  {c.bookmark && <span title="Bookmarked">🔖 </span>}
                  {c.name}
                </span>
                <span className="muted small">
                  {[
                    c.releaseTime,
                    c.unread && c.progress ? `${c.progress}% read` : null,
                    c.isDownloaded ? 'Downloaded' : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
