// App-wide state: settings (with theme), toasts, and event hooks.
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import type {
  AppSettings,
  ReaderSettings,
  ShortcutAction,
} from '@shared/settings';
import { THEMES, type ThemeColors } from './themes';

interface SettingsCtx {
  settings: AppSettings;
  update(patch: Partial<AppSettings>): void;
  updateReader(patch: Partial<ReaderSettings>): void;
}

const Ctx = createContext<SettingsCtx | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const pending = useRef<Partial<AppSettings>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    window.api.getSettings().then(setSettings);
  }, []);

  // Sliders send many changes a second: save at most every 300 ms.
  const flush = useCallback(() => {
    timer.current = null;
    const patch = pending.current;
    pending.current = {};
    window.api.setSettings(patch).catch(() => {});
  }, []);

  const update = useCallback(
    (patch: Partial<AppSettings>) => {
      setSettings(prev =>
        prev
          ? {
              ...prev,
              ...patch,
              reader: { ...prev.reader, ...(patch.reader ?? {}) },
            }
          : prev,
      );
      const p = pending.current;
      pending.current = {
        ...p,
        ...patch,
        ...(patch.reader || p.reader
          ? { reader: { ...(p.reader ?? {}), ...(patch.reader ?? {}) } }
          : {}),
      } as Partial<AppSettings>;
      if (!timer.current) timer.current = setTimeout(flush, 300);
    },
    [flush],
  );

  const updateReader = useCallback(
    (patch: Partial<ReaderSettings>) =>
      update({ reader: patch as ReaderSettings }),
    [update],
  );

  useApplyTheme(settings);

  if (!settings) return null;
  return (
    <Ctx.Provider value={{ settings, update, updateReader }}>
      {children}
    </Ctx.Provider>
  );
}

export function useSettings() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useSettings outside SettingsProvider');
  return ctx;
}

// ---------- theme ----------

function useSystemDark() {
  const query = '(prefers-color-scheme: dark)';
  const [dark, setDark] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const mq = matchMedia(query);
    const on = () => setDark(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return dark;
}

const cssName = (k: string) =>
  '--' + k.replace(/[A-Z]/g, m => '-' + m.toLowerCase());

export function themeColors(s: AppSettings, systemDark: boolean) {
  const dark =
    s.themeMode === 'dark' || (s.themeMode === 'system' && systemDark);
  const theme = THEMES.find(t => t.id === s.themeId) ?? THEMES[0];
  const colors: ThemeColors = { ...(dark ? theme.dark : theme.light) };
  if (dark && s.amoled) {
    colors.background = '#000000';
    colors.surface = '#000000';
  }
  if (s.accentColor) {
    colors.primary = s.accentColor;
    colors.secondaryContainer = `color-mix(in srgb, ${s.accentColor} 30%, ${colors.surface})`;
  }
  return { dark, colors };
}

function useApplyTheme(s: AppSettings | null) {
  const systemDark = useSystemDark();
  useEffect(() => {
    if (!s) return;
    const root = document.documentElement;
    const { dark, colors } = themeColors(s, systemDark);
    for (const [k, v] of Object.entries(colors))
      root.style.setProperty(cssName(k), v);
    root.style.colorScheme = dark ? 'dark' : 'light';
    root.dataset.dark = dark ? '1' : '0';
    root.dataset.density = s.density;
    root.dataset.anim = s.animations ? 'on' : 'off';
    root.style.setProperty('--ui-scale', String(s.uiScale));
    (root.style as CSSStyleDeclaration & { zoom: string }).zoom = String(
      s.uiScale,
    );
  }, [s, systemDark]);
}

// ---------- toasts ----------

type ToastFn = (message: string, kind?: 'info' | 'error') => void;
let pushToast: ToastFn = () => {};
export const toast: ToastFn = (m, k) => pushToast(m, k);

export function Toasts() {
  const [items, setItems] = useState<
    { id: number; message: string; kind: 'info' | 'error' }[]
  >([]);
  useEffect(() => {
    let id = 0;
    pushToast = (message, kind = 'info') => {
      const item = { id: ++id, message, kind };
      setItems(list => [...list.slice(-3), item]);
      setTimeout(
        () => setItems(list => list.filter(x => x.id !== item.id)),
        kind === 'error' ? 7000 : 3500,
      );
    };
  }, []);
  return (
    <div className="toasts">
      {items.map(t => (
        <div key={t.id} className={'toast ' + t.kind}>
          {t.message}
        </div>
      ))}
    </div>
  );
}

export const errorText = (e: unknown) =>
  e instanceof Error ? e.message : String(e);

// ---------- events ----------

/** Calls fn when sync applies changes or a library update finds chapters. */
export function useDataChanged(fn: () => void) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const call = () => ref.current();
    const a = window.api.onSyncApplied(call);
    const b = window.api.onLibraryUpdated(call);
    return () => {
      a();
      b();
    };
  }, []);
}

// ---------- keyboard shortcuts ----------

/** "Ctrl+Shift+K" style name for a key press. */
export function comboFromEvent(e: KeyboardEvent): string {
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  let key = e.key;
  if (key === ' ') key = 'Space';
  else if (key.length === 1) key = key.toUpperCase();
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(key)) return parts.join('+');
  parts.push(key);
  return parts.join('+');
}

export function isTyping(e: KeyboardEvent) {
  const el = e.target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    el.isContentEditable
  );
}

/** Runs handlers[action] when its shortcut is pressed. */
export function useShortcuts(
  handlers: Partial<Record<ShortcutAction, () => void>>,
  extra?: (e: KeyboardEvent) => boolean,
) {
  const { settings } = useSettings();
  const ref = useRef(handlers);
  ref.current = handlers;
  const extraRef = useRef(extra);
  extraRef.current = extra;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.body.dataset.recordingShortcut) return;
      if (extraRef.current?.(e)) return;
      const combo = comboFromEvent(e);
      for (const [action, fn] of Object.entries(ref.current)) {
        if (!fn) continue;
        if (settings.shortcuts[action as ShortcutAction] !== combo) continue;
        // Plain keys don't fire while typing; Ctrl/Alt shortcuts do.
        if (isTyping(e) && !/^(Ctrl|Alt)\+/.test(combo) && combo !== 'F11')
          continue;
        e.preventDefault();
        fn();
        return;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [settings.shortcuts]);
}

// ---------- dates ----------

export function formatDate(
  iso: string | null | undefined,
  fmt: AppSettings['dateFormat'],
): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  if (fmt === 'iso') return d.toISOString().slice(0, 10);
  if (fmt === 'short') return d.toLocaleDateString();
  if (fmt === 'long')
    return d.toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  const s = (Date.now() - d.getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 2) return 'yesterday';
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} days ago`;
  return d.toLocaleDateString();
}

/** Day heading for grouped lists (Updates, History). */
export function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const days = Math.floor(
    (new Date(today.toDateString()).getTime() -
      new Date(d.toDateString()).getTime()) /
      86400000,
  );
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}
