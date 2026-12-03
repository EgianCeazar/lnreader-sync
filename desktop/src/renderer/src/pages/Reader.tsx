import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChapterContent } from '@shared/types';
import type { Navigate } from '../App';
import { loadPrefs, savePrefs, type ReaderPrefs } from '../util';

const THEMES = {
  dark: { bg: '#16181c', fg: '#d9d6cf' },
  sepia: { bg: '#f4ecd8', fg: '#3b3226' },
  light: { bg: '#fafafa', fg: '#1d1d1f' },
};

export function ReaderPage({
  chapterId,
  go,
  back,
}: {
  chapterId: number;
  go: Navigate;
  back: () => void;
}) {
  const [content, setContent] = useState<ChapterContent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<ReaderPrefs>(loadPrefs);
  const [showSettings, setShowSettings] = useState(false);
  const [progress, setProgress] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const lastSaved = useRef(-1);

  useEffect(() => {
    window.api
      .getChapterContent(chapterId)
      .then(setContent)
      .catch(e => setError(e instanceof Error ? e.message : String(e)));
  }, [chapterId]);

  // Once the text is on screen, resume where this chapter was left.
  const resumed = useRef(false);
  useEffect(() => {
    if (!content || resumed.current) return;
    resumed.current = true;
    const el = scroller.current;
    const p = content.chapter.progress ?? 0;
    if (el && p > 0 && p < 97)
      el.scrollTop = (p / 100) * (el.scrollHeight - el.clientHeight);
    lastSaved.current = p;
    window.api.saveProgress(chapterId, p);
  }, [content, chapterId]);

  const currentPercent = () => {
    const el = scroller.current;
    if (!el) return 0;
    const max = el.scrollHeight - el.clientHeight;
    return max <= 0 ? 100 : Math.round((el.scrollTop / max) * 100);
  };

  // Save progress at most every 2 seconds while scrolling, and on leave.
  useEffect(() => {
    const timer = setInterval(() => {
      const p = currentPercent();
      if (content && p !== lastSaved.current) {
        lastSaved.current = p;
        window.api.saveProgress(chapterId, p);
      }
    }, 2000);
    return () => {
      clearInterval(timer);
      if (content) {
        // Leaving a chapter is when the other device wants to know.
        window.api
          .saveProgress(chapterId, currentPercent())
          .finally(() => window.api.syncSoon())
          .catch(() => {});
      }
    };
  }, [chapterId, content]);

  const goTo = useCallback(
    (id: number | null) => {
      if (id && content)
        go({ name: 'reader', chapterId: id, novelId: content.chapter.novelId });
    },
    [content, go],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return;
      if (e.key === 'ArrowRight' || e.key === 'n')
        goTo(content?.nextId ?? null);
      if (e.key === 'ArrowLeft' || e.key === 'p') goTo(content?.prevId ?? null);
      if (e.key === 'Escape') back();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [content, goTo, back]);

  const update = (p: Partial<ReaderPrefs>) => {
    const next = { ...prefs, ...p };
    setPrefs(next);
    savePrefs(next);
  };

  const theme = THEMES[prefs.theme];

  return (
    <div className="reader" style={{ background: theme.bg, color: theme.fg }}>
      <div className="reader-bar">
        <button className="btn small ghost" onClick={back}>
          ← Back
        </button>
        <span className="reader-title">
          {content?.chapter.name ?? 'Loading…'}
        </span>
        <span className="muted small">{progress}%</span>
        <button
          className="btn small ghost"
          disabled={!content?.prevId}
          onClick={() => goTo(content!.prevId)}
        >
          ‹ Prev
        </button>
        <button
          className="btn small ghost"
          disabled={!content?.nextId}
          onClick={() => goTo(content!.nextId)}
        >
          Next ›
        </button>
        <button
          className="btn small ghost"
          onClick={async () => {
            if (!content) return;
            await window.api.toggleBookmark(content.chapter.id);
            setContent({
              ...content,
              chapter: {
                ...content.chapter,
                bookmark: !content.chapter.bookmark,
              },
            });
          }}
        >
          {content?.chapter.bookmark ? '🔖 Bookmarked' : 'Bookmark'}
        </button>
        <button
          className="btn small ghost"
          onClick={() => setShowSettings(s => !s)}
        >
          Aa
        </button>
      </div>
      {showSettings && (
        <div className="reader-settings">
          <label>
            Size{' '}
            <input
              type="range"
              min={14}
              max={30}
              value={prefs.fontSize}
              onChange={e => update({ fontSize: +e.target.value })}
            />{' '}
            {prefs.fontSize}px
          </label>
          <label>
            Line height{' '}
            <input
              type="range"
              min={1.2}
              max={2.4}
              step={0.1}
              value={prefs.lineHeight}
              onChange={e => update({ lineHeight: +e.target.value })}
            />{' '}
            {prefs.lineHeight.toFixed(1)}
          </label>
          <label>
            Width{' '}
            <input
              type="range"
              min={500}
              max={1200}
              step={20}
              value={prefs.width}
              onChange={e => update({ width: +e.target.value })}
            />{' '}
            {prefs.width}px
          </label>
          <label>
            Font{' '}
            <select
              value={prefs.font}
              onChange={e => update({ font: e.target.value })}
            >
              <option value="Georgia, serif">Serif</option>
              <option value="'Segoe UI', system-ui, sans-serif">
                Sans-serif
              </option>
              <option value="'Cascadia Mono', Consolas, monospace">
                Monospace
              </option>
            </select>
          </label>
          <label>
            Theme{' '}
            <select
              value={prefs.theme}
              onChange={e =>
                update({ theme: e.target.value as ReaderPrefs['theme'] })
              }
            >
              <option value="dark">Dark</option>
              <option value="sepia">Sepia</option>
              <option value="light">Light</option>
            </select>
          </label>
        </div>
      )}
      <div
        className="reader-scroll"
        ref={scroller}
        onScroll={() => setProgress(currentPercent())}
      >
        {error && (
          <div className="error-box" style={{ maxWidth: prefs.width }}>
            <p>{error}</p>
          </div>
        )}
        {content && (
          <article
            className="chapter-text"
            style={{
              maxWidth: prefs.width,
              fontSize: prefs.fontSize,
              lineHeight: prefs.lineHeight,
              fontFamily: prefs.font,
            }}
          >
            {content.customCSS && <style>{content.customCSS}</style>}
            <h2>{content.chapter.name}</h2>
            <div dangerouslySetInnerHTML={{ __html: content.html }} />
            <div className="chapter-nav">
              <button
                className="btn ghost"
                disabled={!content.prevId}
                onClick={() => goTo(content.prevId)}
              >
                ‹ Previous chapter
              </button>
              <button
                className="btn"
                disabled={!content.nextId}
                onClick={() => goTo(content.nextId)}
              >
                Next chapter ›
              </button>
            </div>
          </article>
        )}
      </div>
    </div>
  );
}
