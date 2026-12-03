import { useEffect, useState } from 'react';
import { LibraryPage } from './pages/Library';
import { BrowsePage } from './pages/Browse';
import { SourcePage } from './pages/Source';
import { NovelPage } from './pages/Novel';
import { ReaderPage } from './pages/Reader';
import { HistoryPage } from './pages/History';
import { SettingsPage } from './pages/Settings';
import { SyncPrompt } from './pages/SyncPrompt';

export type Route =
  | { name: 'library' }
  | { name: 'history' }
  | { name: 'browse' }
  | { name: 'source'; pluginId: string; pluginName: string }
  | { name: 'novel'; novelId?: number; pluginId: string; path: string }
  | { name: 'reader'; chapterId: number; novelId: number }
  | { name: 'settings' };

export type Navigate = (r: Route) => void;

const tabs: { route: Route['name']; label: string; icon: string }[] = [
  { route: 'library', label: 'Library', icon: '📚' },
  { route: 'history', label: 'History', icon: '🕘' },
  { route: 'browse', label: 'Browse', icon: '🧭' },
  { route: 'settings', label: 'Settings', icon: '⚙' },
];

export function App() {
  const [stack, setStack] = useState<Route[]>([{ name: 'library' }]);
  const route = stack[stack.length - 1];
  const go: Navigate = r => {
    // Top-level tabs reset the history; anything else is pushed.
    if (tabs.some(t => t.route === r.name)) setStack([r]);
    else if (r.name === 'reader' && route.name === 'reader')
      setStack(s => [...s.slice(0, -1), r]);
    else setStack(s => [...s, r]);
  };
  const back = () => setStack(s => (s.length > 1 ? s.slice(0, -1) : s));

  // When another device's changes arrive, re-render the current page (not
  // the reader, which would lose the scroll position).
  const [syncVersion, setSyncVersion] = useState(0);
  useEffect(
    () => window.api.onSyncApplied(() => setSyncVersion(v => v + 1)),
    [],
  );

  if (route.name === 'reader') {
    return (
      <ReaderPage
        key={route.chapterId}
        chapterId={route.chapterId}
        go={go}
        back={back}
      />
    );
  }

  return (
    <div className="shell">
      <SyncPrompt />
      <nav className="sidebar">
        <div className="brand">LNReader</div>
        {tabs.map(t => (
          <button
            key={t.route}
            className={
              'nav-item' + (stack[0].name === t.route ? ' active' : '')
            }
            onClick={() => go({ name: t.route } as Route)}
          >
            <span className="nav-icon">{t.icon}</span>
            {t.label}
          </button>
        ))}
      </nav>
      <main className="content">
        {stack.length > 1 && (
          <button className="back" onClick={back}>
            ← Back
          </button>
        )}
        {route.name === 'library' && <LibraryPage key={syncVersion} go={go} />}
        {route.name === 'history' && <HistoryPage key={syncVersion} go={go} />}
        {route.name === 'browse' && <BrowsePage go={go} />}
        {route.name === 'source' && (
          <SourcePage key={route.pluginId} {...route} go={go} />
        )}
        {route.name === 'novel' && (
          <NovelPage
            key={route.pluginId + route.path + syncVersion}
            {...route}
            go={go}
          />
        )}
        {route.name === 'settings' && <SettingsPage />}
      </main>
    </div>
  );
}
