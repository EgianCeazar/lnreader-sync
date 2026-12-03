import { useCallback, useEffect, useState } from 'react';
import type { TabId } from '@shared/settings';
import type { Task } from '@shared/types';
import { Icon, type IconName } from './icons';
import {
  SettingsProvider,
  Toasts,
  toast,
  useDataChanged,
  useSettings,
  useShortcuts,
} from './state';
import { DialogHost, MenuHost } from './ui';
import { LibraryPage } from './pages/Library';
import { UpdatesPage } from './pages/Updates';
import { HistoryPage } from './pages/History';
import { BrowsePage } from './pages/Browse';
import { Notices, usePluginUpdateCount } from './updates';
import { SourcePage } from './pages/Source';
import { NovelPage } from './pages/Novel';
import { ReaderPage } from './pages/Reader';
import { MorePage } from './pages/More';
import { DownloadsPage } from './pages/Downloads';
import { CategoriesPage } from './pages/Categories';
import { StatsPage } from './pages/Stats';
import { TasksPage } from './pages/Tasks';
import { AboutPage } from './pages/About';
import { SettingsPage, type SettingsSection } from './pages/Settings';
import { SyncPrompt } from './pages/SyncPrompt';
import logo from './assets/logo.png';

export type Route =
  | { name: TabId }
  | { name: 'source'; pluginId: string; pluginName: string }
  | { name: 'novel'; novelId?: number; pluginId: string; path: string }
  | { name: 'reader'; chapterId: number; novelId: number }
  | { name: 'settings'; section?: SettingsSection }
  | { name: 'downloads' }
  | { name: 'categories' }
  | { name: 'stats' }
  | { name: 'tasks' }
  | { name: 'about' };

export type Navigate = (r: Route) => void;

export const TAB_INFO: Record<TabId, { label: string; icon: IconName }> = {
  library: { label: 'Library', icon: 'library' },
  updates: { label: 'Updates', icon: 'updates' },
  history: { label: 'History', icon: 'history' },
  browse: { label: 'Browse', icon: 'browse' },
  more: { label: 'More', icon: 'more' },
};
const TAB_IDS = Object.keys(TAB_INFO) as TabId[];

export function App() {
  return (
    <SettingsProvider>
      <Shell />
      <MenuHost />
      <DialogHost />
      <Toasts />
    </SettingsProvider>
  );
}

function Shell() {
  const { settings } = useSettings();
  const [stack, setStack] = useState<Route[]>(() => [
    { name: settings.startTab },
  ]);
  const route = stack[stack.length - 1];

  const go: Navigate = useCallback(r => {
    setStack(s => {
      const top = s[s.length - 1];
      // Top-level tabs reset the history; anything else is pushed.
      if (TAB_IDS.includes(r.name as TabId)) return [r];
      if (r.name === 'reader' && top.name === 'reader')
        return [...s.slice(0, -1), r];
      if (r.name === 'settings' && top.name === 'settings')
        return [...s.slice(0, -1), r];
      return [...s, r];
    });
  }, []);
  const back = useCallback(
    () => setStack(s => (s.length > 1 ? s.slice(0, -1) : s)),
    [],
  );

  // Mouse "back" button.
  useEffect(() => {
    const onUp = (e: MouseEvent) => {
      if (e.button === 3) {
        e.preventDefault();
        back();
      }
    };
    window.addEventListener('mouseup', onUp);
    return () => window.removeEventListener('mouseup', onUp);
  }, [back]);

  const inReader = route.name === 'reader';
  useShortcuts({
    goLibrary: () => go({ name: 'library' }),
    goUpdates: () => go({ name: 'updates' }),
    goHistory: () => go({ name: 'history' }),
    goBrowse: () => go({ name: 'browse' }),
    goMore: () => go({ name: 'more' }),
    goSettings: () => go({ name: 'settings' }),
    ...(inReader
      ? {}
      : {
          back,
          search: () =>
            document.querySelector<HTMLInputElement>('[data-search]')?.focus(),
          updateLibrary: () => {
            window.api.updateLibrary();
            toast('Updating library…');
          },
        }),
  });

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

  const tab = stack[0].name;
  const pos = settings.navPosition;

  return (
    <div className={`shell nav-${pos} navstyle-${settings.navStyle}`}>
      <SyncPrompt />
      <Notices go={go} />
      <NavBar current={tab} route={route} go={go} />
      <main className="content" key={stack.length + route.name}>
        <Page
          route={route}
          go={go}
          back={stack.length > 1 ? back : undefined}
        />
      </main>
    </div>
  );
}

function Page({
  route,
  go,
  back,
}: {
  route: Route;
  go: Navigate;
  back?: () => void;
}) {
  switch (route.name) {
    case 'library':
      return <LibraryPage go={go} />;
    case 'updates':
      return <UpdatesPage go={go} />;
    case 'history':
      return <HistoryPage go={go} />;
    case 'browse':
      return <BrowsePage go={go} />;
    case 'more':
      return <MorePage go={go} />;
    case 'source':
      return <SourcePage key={route.pluginId} {...route} go={go} back={back} />;
    case 'novel':
      return (
        <NovelPage
          key={route.pluginId + route.path}
          {...route}
          go={go}
          back={back}
        />
      );
    case 'settings':
      return <SettingsPage section={route.section} go={go} back={back} />;
    case 'downloads':
      return <DownloadsPage go={go} back={back} />;
    case 'categories':
      return <CategoriesPage back={back} />;
    case 'stats':
      return <StatsPage back={back} />;
    case 'tasks':
      return <TasksPage back={back} />;
    case 'about':
      return <AboutPage back={back} />;
    default:
      return null;
  }
}

/** Running tasks, kept up to date from the main process. */
export function useTasks() {
  const [tasks, setTasks] = useState<Task[]>([]);
  useEffect(() => {
    window.api.getTasks().then(setTasks);
    return window.api.onTasksChanged(setTasks);
  }, []);
  return tasks;
}

function useUnreadUpdates() {
  const [count, setCount] = useState(0);
  const load = useCallback(
    () =>
      window.api
        .getUpdates()
        .then(u => setCount(u.filter(x => x.unread).length))
        .catch(() => {}),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);
  useDataChanged(load);
  return count;
}

function NavBar({
  current,
  route,
  go,
}: {
  current: Route['name'];
  route: Route;
  go: Navigate;
}) {
  const { settings } = useSettings();
  const tasks = useTasks();
  const updates = useUnreadUpdates();
  const extensionUpdates = usePluginUpdateCount();
  const active = tasks.find(t => t.status === 'running');
  const queued = tasks.filter(t => t.status === 'queued').length;
  const horizontal =
    settings.navPosition === 'top' || settings.navPosition === 'bottom';
  const showLabels = settings.navStyle !== 'icons';
  // Settings and the task spinner have their own buttons, so don't also
  // light up the tab they were opened from.
  const ownButton =
    route.name === 'settings' || (route.name === 'tasks' && !!active);

  return (
    <nav className="nav" aria-label="Main">
      {!horizontal && (
        <div className="brand" title="LNReader Desktop">
          <img src={logo} alt="" className="brand-logo" />
          <span className="brand-name nav-label">LNReader</span>
        </div>
      )}
      <div className="nav-items">
        {settings.tabs
          .filter(t => t.visible)
          .map(t => {
            const info = TAB_INFO[t.id];
            const badge =
              t.id === 'updates'
                ? updates
                : t.id === 'browse'
                ? extensionUpdates
                : 0;
            return (
              <button
                key={t.id}
                className={
                  'nav-item' + (current === t.id && !ownButton ? ' active' : '')
                }
                onClick={() => go({ name: t.id })}
                title={info.label}
              >
                <span className="nav-icon-wrap">
                  <Icon name={info.icon} size={22} />
                  {badge > 0 && (
                    <span className="nav-badge">
                      {badge > 99 ? '99+' : badge}
                    </span>
                  )}
                </span>
                {showLabels && <span className="nav-label">{info.label}</span>}
              </button>
            );
          })}
      </div>
      <div className="nav-end">
        {active && (
          <button
            className={'nav-item' + (route.name === 'tasks' ? ' active' : '')}
            onClick={() => go({ name: 'tasks' })}
            title={`${active.title}: ${active.done}/${active.total}${
              queued ? ` (+${queued} queued)` : ''
            }`}
          >
            <span className="nav-icon-wrap">
              <span className="spinner" />
            </span>
            {showLabels && (
              <span className="nav-label">
                {active.done}/{active.total}
              </span>
            )}
          </button>
        )}
        <button
          className={'nav-item' + (route.name === 'settings' ? ' active' : '')}
          onClick={() => go({ name: 'settings' })}
          title="Settings"
        >
          <span className="nav-icon-wrap">
            <Icon name="settings" size={22} />
          </span>
          {showLabels && <span className="nav-label">Settings</span>}
        </button>
      </div>
    </nav>
  );
}
