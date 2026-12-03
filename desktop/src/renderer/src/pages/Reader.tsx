import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReaderSettings } from '@shared/settings';
import type { ChapterContent } from '@shared/types';
import type { Navigate } from '../App';
import {
  ReaderSettingsBody,
  ReaderSettingsTabs,
  type ReaderTab,
} from '../readerSettings';
import { errorText, toast, useSettings, useShortcuts } from '../state';
import { IconButton } from '../ui';

/** Auto-scroll / read-aloud carry on into the next chapter. */
const CONTINUE_KEY = 'reader:continue';
/** How far to scroll past the end of a chapter to open the next one. */
const PULL_PX = 500;
/** Scrolling that arrives at the end (momentum) doesn't count for this long. */
const PULL_GRACE_MS = 400;

export function ReaderPage({
  chapterId,
  go,
  back,
}: {
  chapterId: number;
  go: Navigate;
  back: () => void;
}) {
  const { settings } = useSettings();
  const r = settings.reader;
  const [content, setContent] = useState<ChapterContent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<ReaderTab | null>(null);
  const [progress, setProgress] = useState(0);
  const [barsVisible, setBarsVisible] = useState(true);
  const [autoScroll, setAutoScroll] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [fullscreen, setFullscreen] = useState(!!document.fullscreenElement);
  const [clock, setClock] = useState(() => new Date());
  /** 0-1: how far past the end the reader has scrolled. */
  const [pull, setPull] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const article = useRef<HTMLDivElement>(null);
  const lastSaved = useRef(-1);
  /** Position at the last scroll event, saved when leaving the chapter. */
  const lastSeen = useRef<number | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    window.api
      .getChapterContent(chapterId)
      .then(setContent)
      .catch(e => setError(errorText(e)));
  }, [chapterId]);

  const html = useMemo(
    () => (content ? cleanChapter(content.html, r) : ''),
    [content, r.hideText, r.removeExtraSpacing], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const currentPercent = () => {
    const el = scroller.current;
    // Not laid out (unmounting, hidden, styles not loaded): keep what we had
    // rather than calling the chapter finished.
    if (
      !el ||
      !el.isConnected ||
      el.clientHeight === 0 ||
      getComputedStyle(el).overflowY === 'visible'
    )
      return Math.max(0, lastSaved.current);
    const max = el.scrollHeight - el.clientHeight;
    return max <= 0 ? 100 : Math.round((el.scrollTop / max) * 100);
  };

  // Once the text is on screen, resume where this chapter was left.
  const resumed = useRef(false);
  useEffect(() => {
    if (!content || resumed.current) return;
    resumed.current = true;
    lastSeen.current = null;
    const el = scroller.current;
    const p = content.chapter.progress ?? 0;
    if (el && p > 0 && p < 97)
      el.scrollTop = (p / 100) * (el.scrollHeight - el.clientHeight);
    lastSaved.current = p;
    setProgress(currentPercent());
    window.api.saveProgress(chapterId, p);
    // Keep auto-scroll / read-aloud going from the previous chapter.
    const carry = sessionStorage.getItem(CONTINUE_KEY);
    sessionStorage.removeItem(CONTINUE_KEY);
    if (carry === 'scroll') setAutoScroll(true);
    if (carry === 'tts') setSpeaking(true);
  }, [content, chapterId]);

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
          .saveProgress(chapterId, lastSeen.current ?? currentPercent())
          .finally(() => window.api.syncSoon())
          .catch(() => {});
      }
    };
  }, [chapterId, content]);

  // Time tracking: count time while the window is focused and the reader
  // was used in the last two minutes.
  useEffect(() => {
    let lastActivity = Date.now();
    let seconds = 0;
    const active = () => (lastActivity = Date.now());
    const events = ['mousemove', 'keydown', 'wheel', 'mousedown'];
    events.forEach(e => window.addEventListener(e, active, { passive: true }));
    const tick = setInterval(() => {
      if (document.hasFocus() && Date.now() - lastActivity < 120000)
        seconds += 5;
      if (seconds >= 60) {
        window.api.addReadingTime(chapterId, seconds);
        seconds = 0;
      }
    }, 5000);
    return () => {
      events.forEach(e => window.removeEventListener(e, active));
      clearInterval(tick);
      if (seconds) window.api.addReadingTime(chapterId, seconds);
    };
  }, [chapterId]);

  const goTo = useCallback(
    (id: number | null, carry?: 'scroll' | 'tts') => {
      if (!id || !content) return;
      if (carry) sessionStorage.setItem(CONTINUE_KEY, carry);
      go({ name: 'reader', chapterId: id, novelId: content.chapter.novelId });
    },
    [content, go],
  );

  const page = useCallback(
    (dir: 1 | -1) => {
      const el = scroller.current;
      if (!el) return;
      const atEnd = el.scrollTop + el.clientHeight >= el.scrollHeight - 2;
      if (dir === 1 && atEnd && content?.nextId) return goTo(content.nextId);
      if (dir === -1 && el.scrollTop <= 0 && content?.prevId)
        return goTo(content.prevId);
      const step = el.clientHeight - r.fontSize * r.lineHeight * 1.5;
      el.scrollBy({
        top: dir * step,
        behavior:
          settings.animations && r.pageMode === 'scroll' ? 'smooth' : 'auto',
      });
    },
    [content, goTo, r, settings.animations],
  );

  const toggleBookmark = async () => {
    if (!content) return;
    await window.api.toggleBookmark(content.chapter.id);
    setContent({
      ...content,
      chapter: { ...content.chapter, bookmark: !content.chapter.bookmark },
    });
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen();
  };
  useEffect(() => {
    const on = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);

  useShortcuts(
    {
      back,
      nextChapter: () => goTo(content?.nextId ?? null),
      prevChapter: () => goTo(content?.prevId ?? null),
      pageDown: () => page(1),
      pageUp: () => page(-1),
      bookmark: toggleBookmark,
      fullscreen: toggleFullscreen,
      readerSettings: () => setPanel(p => (p ? null : 'display')),
      autoScroll: () => setAutoScroll(a => !a),
      readAloud: () => setSpeaking(s => !s),
    },
    e => {
      // Escape: close the panel first, leave fullscreen (browser does it),
      // otherwise go back.
      if (e.key !== 'Escape') return false;
      if (panel) setPanel(null);
      else if (!document.fullscreenElement) back();
      return true;
    },
  );

  // Pages mode: the mouse wheel moves one screen.
  useEffect(() => {
    const el = scroller.current;
    if (!el || r.pageMode !== 'pages') return;
    let lock = 0;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) return;
      e.preventDefault();
      if (Date.now() - lock < 250) return;
      lock = Date.now();
      page(e.deltaY > 0 ? 1 : -1);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [r.pageMode, page]);

  // Scroll mode: scrolling on at the end of a chapter opens the next one.
  const pullEnabled =
    r.pageMode === 'scroll' && r.scrollToNext && !!content?.nextId;
  useEffect(() => {
    setPull(0);
    const el = scroller.current;
    if (!el || !pullEnabled || !content?.nextId) return;
    const nextId = content.nextId;
    let amount = 0;
    let endSince = 0;
    let reset: ReturnType<typeof setTimeout> | undefined;
    const clear = () => {
      amount = 0;
      setPull(0);
    };
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) return;
      const atEnd = el.scrollTop + el.clientHeight >= el.scrollHeight - 2;
      if (!atEnd || e.deltaY <= 0) {
        endSince = 0;
        if (amount) clear();
        return;
      }
      if (!endSince) endSince = Date.now();
      if (Date.now() - endSince < PULL_GRACE_MS) return;
      amount +=
        e.deltaMode === 1
          ? e.deltaY * 40
          : e.deltaMode === 2
          ? e.deltaY * el.clientHeight
          : e.deltaY;
      clearTimeout(reset);
      reset = setTimeout(clear, 800);
      if (amount >= PULL_PX) {
        amount = 0;
        goTo(nextId);
      } else setPull(amount / PULL_PX);
    };
    el.addEventListener('wheel', onWheel, { passive: true });
    return () => {
      clearTimeout(reset);
      el.removeEventListener('wheel', onWheel);
    };
  }, [pullEnabled, content, goTo]);

  // Auto-scroll.
  useEffect(() => {
    if (!autoScroll) return;
    let frame = 0;
    let last = performance.now();
    let carry = 0;
    const step = (t: number) => {
      const el = scroller.current;
      if (!el) return;
      carry += ((t - last) / 1000) * r.autoScrollSpeed;
      last = t;
      if (carry >= 1) {
        el.scrollTop += Math.floor(carry);
        carry -= Math.floor(carry);
      }
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 1) {
        if (content?.nextId) goTo(content.nextId, 'scroll');
        else setAutoScroll(false);
        return;
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [autoScroll, r.autoScrollSpeed, content, goTo]);

  // Read aloud, paragraph by paragraph, highlighting the current one.
  useEffect(() => {
    if (!speaking || !content || !article.current) return;
    if (typeof speechSynthesis === 'undefined') {
      toast('Read aloud is not available on this system', 'error');
      setSpeaking(false);
      return;
    }
    const blocks = [
      ...article.current.querySelectorAll<HTMLElement>(
        'p, h1, h2, h3, h4, li, blockquote',
      ),
    ].filter(b => b.innerText.trim());
    // Start from the first paragraph on screen.
    const top = scroller.current!.getBoundingClientRect().top;
    let i = Math.max(
      0,
      blocks.findIndex(b => b.getBoundingClientRect().bottom > top + 10),
    );
    let stopped = false;
    const voice = speechSynthesis.getVoices().find(v => v.name === r.ttsVoice);
    const speakNext = () => {
      blocks.forEach(b => b.classList.remove('tts-current'));
      if (stopped) return;
      if (i >= blocks.length) {
        if (content.nextId) goTo(content.nextId, 'tts');
        else setSpeaking(false);
        return;
      }
      const block = blocks[i++];
      block.classList.add('tts-current');
      block.scrollIntoView({ block: 'center', behavior: 'smooth' });
      const u = new SpeechSynthesisUtterance(block.innerText);
      if (voice) u.voice = voice;
      u.rate = r.ttsRate;
      u.pitch = r.ttsPitch;
      u.onend = speakNext;
      u.onerror = () => !stopped && setSpeaking(false);
      speechSynthesis.speak(u);
    };
    speechSynthesis.cancel();
    speakNext();
    return () => {
      stopped = true;
      speechSynthesis.cancel();
      blocks.forEach(b => b.classList.remove('tts-current'));
    };
  }, [speaking, content, r.ttsVoice, r.ttsRate, r.ttsPitch, goTo]);

  // Bars: hide after a moment when "hide bars" is on; mouse movement shows them.
  const poke = useCallback(() => {
    if (!r.autoHideBars) return;
    setBarsVisible(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setBarsVisible(false), 2500);
  }, [r.autoHideBars]);
  useEffect(() => {
    if (!r.autoHideBars) {
      setBarsVisible(true);
      return;
    }
    poke();
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, [r.autoHideBars, poke]);
  const showBars = barsVisible || !!panel;

  useEffect(() => {
    if (!r.showClock) return;
    const t = setInterval(() => setClock(new Date()), 15000);
    return () => clearInterval(t);
  }, [r.showClock]);

  const onTextClick = (e: React.MouseEvent) => {
    if (!r.tapToTurn) return;
    if ((e.target as HTMLElement).closest('a, button, input')) return;
    if (window.getSelection()?.toString()) return;
    const w = scroller.current!.clientWidth;
    const x = e.clientX - scroller.current!.getBoundingClientRect().left;
    if (x < w / 3) page(-1);
    else if (x > (w * 2) / 3) page(1);
    else setBarsVisible(v => !v);
  };

  const fontFamily = r.font || 'inherit';
  const style = {
    '--r-bg': r.bg,
    '--r-fg': r.fg,
    '--r-size': r.fontSize + 'px',
    '--r-line': r.lineHeight,
    '--r-para': r.paragraphSpacing + 'em',
    '--r-width': r.width + 'px',
    '--r-pad': r.padding + 'px',
    '--r-align': r.textAlign,
    '--r-font': fontFamily,
  } as React.CSSProperties;

  return (
    <div
      className={'reader' + (showBars ? '' : ' bars-hidden')}
      style={style}
      onMouseMove={poke}
    >
      <div className="reader-bar top">
        <IconButton icon="back" title="Back (Esc)" onClick={back} />
        <div className="reader-title">
          <strong>{content?.chapter.name ?? 'Loading…'}</strong>
        </div>
        <IconButton
          icon="prev"
          title="Previous chapter"
          disabled={!content?.prevId}
          onClick={() => goTo(content!.prevId)}
        />
        <IconButton
          icon="next"
          title="Next chapter"
          disabled={!content?.nextId}
          onClick={() => goTo(content!.nextId)}
        />
        <IconButton
          icon={content?.chapter.bookmark ? 'bookmark' : 'bookmarkOutline'}
          title={content?.chapter.bookmark ? 'Remove bookmark' : 'Bookmark'}
          active={content?.chapter.bookmark}
          onClick={toggleBookmark}
        />
        <IconButton
          icon={speaking ? 'pause' : 'readAloud'}
          title={speaking ? 'Stop reading aloud' : 'Read aloud'}
          active={speaking}
          onClick={() => setSpeaking(s => !s)}
        />
        <IconButton
          icon={autoScroll ? 'pause' : 'play'}
          title={autoScroll ? 'Stop auto-scroll' : 'Auto-scroll'}
          active={autoScroll}
          onClick={() => setAutoScroll(a => !a)}
        />
        <IconButton
          icon={fullscreen ? 'fullscreenExit' : 'fullscreen'}
          title="Fullscreen"
          onClick={toggleFullscreen}
        />
        <IconButton
          icon="textSize"
          title="Reader settings"
          active={!!panel}
          onClick={() => setPanel(p => (p ? null : 'display'))}
        />
      </div>

      <div className="reader-body">
        <div
          className="reader-scroll"
          ref={scroller}
          onScroll={() => {
            const p = currentPercent();
            lastSeen.current = p;
            setProgress(p);
          }}
          onClick={onTextClick}
        >
          {error && (
            <div className="error-box reader-error">
              <p>{error}</p>
              {content === null && (
                <button className="btn small" onClick={back}>
                  Go back
                </button>
              )}
            </div>
          )}
          {content && (
            <article className="chapter-text" ref={article}>
              {content.customCSS && (
                <style>{scopeCss(content.customCSS)}</style>
              )}
              {r.customCSS && <style>{scopeCss(r.customCSS)}</style>}
              <h2 className="chapter-heading">{content.chapter.name}</h2>
              <div dangerouslySetInnerHTML={{ __html: html }} />
              <div className="chapter-nav">
                <button
                  className="btn ghost"
                  disabled={!content.prevId}
                  onClick={() => goTo(content.prevId)}
                >
                  Previous chapter
                </button>
                <button
                  className="btn"
                  disabled={!content.nextId}
                  onClick={() => goTo(content.nextId)}
                >
                  Next chapter
                </button>
              </div>
              {pullEnabled && (
                <div
                  className={'pull-next' + (pull > 0 ? ' pulling' : '')}
                  style={{ '--pull': pull } as React.CSSProperties}
                >
                  <div className="pull-next-bar">
                    <span />
                  </div>
                  <span>
                    {pull > 0
                      ? 'Keep scrolling for the next chapter'
                      : 'Scroll down to continue to the next chapter'}
                  </span>
                </div>
              )}
            </article>
          )}
        </div>

        {panel && (
          <aside
            className="reader-panel"
            onMouseMove={e => e.stopPropagation()}
          >
            <div className="reader-panel-head">
              <strong>Reader settings</strong>
              <IconButton
                icon="close"
                title="Close"
                onClick={() => setPanel(null)}
              />
            </div>
            <ReaderSettingsTabs tab={panel} onTab={setPanel} />
            <div className="reader-panel-body">
              <ReaderSettingsBody tab={panel} />
            </div>
          </aside>
        )}
      </div>

      {(r.showSeekbar || r.showProgress || r.showClock) && (
        <div className="reader-bar bottom">
          {r.showSeekbar && (
            <input
              className="seekbar"
              type="range"
              min={0}
              max={100}
              value={progress}
              onChange={e => {
                const el = scroller.current;
                if (el)
                  el.scrollTop =
                    (+e.target.value / 100) *
                    (el.scrollHeight - el.clientHeight);
              }}
              aria-label="Position in chapter"
            />
          )}
          {r.showProgress && <span className="muted small">{progress}%</span>}
          {r.showClock && (
            <span className="muted small">
              {clock.toLocaleTimeString(undefined, {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/** Applies "hide text" and "remove extra spacing" to the chapter HTML. */
function cleanChapter(html: string, r: ReaderSettings): string {
  const hide = r.hideText
    .split('\n')
    .map(s => s.trim())
    .filter(Boolean);
  if (!hide.length && !r.removeExtraSpacing) return html;
  const doc = new DOMParser().parseFromString(
    `<div id="root">${html}</div>`,
    'text/html',
  );
  const root = doc.getElementById('root')!;
  if (hide.length) {
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    for (const node of nodes) {
      let text = node.data;
      for (const h of hide) {
        const re = new RegExp(h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
        text = text.replace(re, '');
      }
      if (text !== node.data) node.data = text;
    }
  }
  if (r.removeExtraSpacing || hide.length) {
    for (const p of [...root.querySelectorAll('p, div, span')]) {
      if (!p.textContent?.replace(/ /g, '').trim() && !p.querySelector('img'))
        p.remove();
    }
  }
  if (r.removeExtraSpacing) {
    for (const br of [...root.querySelectorAll('br + br')]) br.remove();
  }
  return root.innerHTML;
}

/** Keeps the user's CSS inside the chapter text. */
function scopeCss(css: string): string {
  return `@scope (.chapter-text) { ${css} }`;
}
