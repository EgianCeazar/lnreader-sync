import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  nativeTheme,
  net,
  protocol,
  session,
  shell,
} from 'electron';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { AppSettings } from '@shared/settings';
import type { Api, ContinueHint, PluginItem } from '@shared/types';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { Db } from './db';
import { Library } from './library';
import { PluginManager } from './plugins/manager';
import { initUserAgent, setUserAgent } from './plugins/fetch';
import { store } from './plugins/storage';
import { openSiteWindow } from './plugins/webview';
import { exportBackup, importBackup } from './backup';
import { SyncManager } from './sync/manager';
import { SettingsStore } from './settings';
import { sleep, TaskQueue } from './tasks';
import { initLog, logDir, logError } from './log';
import { loadWindowState, trackWindowState } from './windowState';
import { Updater } from './updater';
import appIcon from '../../resources/icon.png?asset';

const DOH_SERVERS: Record<AppSettings['doh'], string | null> = {
  off: null,
  cloudflare: 'https://cloudflare-dns.com/dns-query',
  google: 'https://dns.google/dns-query',
  adguard: 'https://dns.adguard-dns.com/dns-query',
  quad9: 'https://dns.quad9.net/dns-query',
};

function applyDoh(mode: AppSettings['doh']) {
  const server = DOH_SERVERS[mode];
  app.configureHostResolver(
    server
      ? { secureDnsMode: 'secure', secureDnsServers: [server] }
      : { secureDnsMode: 'automatic' },
  );
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'lnimg',
    privileges: { standard: true, secure: true, supportFetchAPI: true },
  },
]);

let mainWindow: BrowserWindow | null = null;

// Linux: app data belongs in XDG data, not ~/.config, and without a space in the name.
// Must run before anything reads userData (including the single-instance lock).
if (process.platform === 'linux') {
  app.setPath(
    'userData',
    join(
      process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'),
      'lnreader-desktop',
    ),
  );
}

// One copy at a time: two would share the database and sync as one device.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
}

function createWindow(onClosed: () => void) {
  const stateFile = join(app.getPath('userData'), 'window-state.json');
  const state = loadWindowState(stateFile);
  mainWindow = new BrowserWindow({
    width: state.bounds?.width ?? 1280,
    height: state.bounds?.height ?? 860,
    x: state.bounds?.x,
    y: state.bounds?.y,
    show: false,
    minWidth: 720,
    minHeight: 520,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1b1b1f' : '#fefbff',
    title: 'LNReader Desktop',
    icon: appIcon,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
    },
  });
  const win = mainWindow;
  trackWindowState(win, stateFile);
  win.once('ready-to-show', () => {
    if (state.maximized) win.maximize();
    win.show();
  });
  win.on('closed', () => {
    mainWindow = null;
    onClosed();
  });
  win.webContents.on('render-process-gone', (_e, d) =>
    logError('window renderer gone', d.reason, d.exitCode),
  );
  win.webContents.on('console-message', e => {
    if (e.level === 'error') logError('renderer:', e.message);
  });
  // Links inside chapters open in the system browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('http://localhost') && !url.startsWith('file:')) {
      e.preventDefault();
      if (/^https?:/.test(url)) shell.openExternal(url);
    }
  });
  if (process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

app.whenReady().then(() => {
  if (!gotLock) return;
  const dataDir = app.getPath('userData');
  initLog(dataDir, app.getVersion());
  const pluginsDir = join(dataDir, 'plugins');
  const db = new Db(join(dataDir, 'lnreader.db'));
  const settings = new SettingsStore(join(dataDir, 'settings.json'));
  const send = (channel: string, payload?: unknown) =>
    mainWindow?.webContents.send(channel, payload);
  const tasks = new TaskQueue(list => send('tasks:changed', list));
  initUserAgent(settings.get().userAgent);
  applyDoh(settings.get().doh);
  nativeTheme.themeSource = settings.get().themeMode;
  settings.onChange((s, patch) => {
    if (patch.userAgent !== undefined) setUserAgent(s.userAgent);
    if (patch.doh !== undefined) applyDoh(s.doh);
    if (patch.themeMode !== undefined) nativeTheme.themeSource = s.themeMode;
  });
  store.open(join(dataDir, 'plugin-storage.json'));
  const plugins = new PluginManager(pluginsDir);
  plugins.loadAll();
  const library = new Library(db, plugins, join(dataDir, 'novels'));
  const sync = new SyncManager(
    db,
    () => {
      mainWindow?.webContents.send('sync:applied');
      offerContinue();
    },
    {
      // Extensions and repositories follow the user across devices.
      async list(kind) {
        if (kind === 'plugin') {
          return Object.fromEntries(
            plugins
              .getInstalled()
              .map(p => [p.id, { ...p } as Record<string, unknown>]),
          );
        }
        return Object.fromEntries(db.listRepositories().map(r => [r.url, {}]));
      },
      async apply(rec, present) {
        if (rec.kind === 'plugin') {
          if (present && !plugins.isInstalled(rec.id)) {
            // Install only what one of this PC's repositories lists, from
            // the repository's own address (not one carried in sync data).
            const find = (list?: { plugins: PluginItem[] } | null) =>
              list?.plugins.find(p => p.id === rec.id);
            let item = find(availableCache);
            if (!item) {
              const urls = db
                .listRepositories()
                .filter(r => r.enabled)
                .map(r => r.url);
              availableCache = await plugins.fetchRepositories(urls);
              item = find(availableCache);
            }
            if (!item)
              throw new Error(
                `Extension ${rec.id} isn't in any of your repositories yet`,
              );
            await plugins.install(item);
          } else if (!present && plugins.isInstalled(rec.id)) {
            plugins.uninstall(rec.id);
          }
        } else if (present) {
          db.addRepository(rec.id);
        } else {
          const repo = db.listRepositories().find(r => r.url === rec.id);
          if (repo) db.removeRepository(repo.id);
        }
        availableCache = null;
      },
    },
    () => BrowserWindow.getFocusedWindow() !== null,
  );
  app.on('browser-window-focus', () => sync.focused());
  const synced = sync.sync;
  let availableCache: Awaited<ReturnType<Api['listAvailablePlugins']>> | null =
    null;
  /** Records a local change for sync and schedules a sync. */
  const track = async (fn: () => Promise<void>, progressOnly = false) => {
    try {
      await fn();
      if (progressOnly) sync.progressChanged();
      else sync.changed();
    } catch (e) {
      console.error('sync record failed', e);
    }
  };

  /** Chapters waiting in a download task (so they aren't queued twice). */
  const queuedChapters = new Set<number>();

  /** Downloads chapters one by one in the task queue. */
  const queueDownloads = (ids: number[], title: string) => {
    const pending = ids.filter(
      id => !queuedChapters.has(id) && !db.getChapter(id)?.isDownloaded,
    );
    if (!pending.length) return;
    pending.forEach(id => queuedChapters.add(id));
    tasks.add('download', title, pending.length, async ctx => {
      try {
        await downloadAll(ctx, pending);
      } finally {
        pending.forEach(id => queuedChapters.delete(id));
      }
    });
  };
  const downloadAll = async (
    ctx: Parameters<Parameters<TaskQueue['add']>[3]>[0],
    pending: number[],
  ) => {
    {
      let failed = 0;
      for (const [i, id] of pending.entries()) {
        const chapter = db.getChapter(id);
        ctx.progress(i, chapter?.name);
        if (!chapter || chapter.isDownloaded) continue;
        const r = await library.downloadChapters([id]);
        failed += r.failed;
        // Let open screens tick this chapter now, not when the batch ends.
        if (r.ok) send('downloads:changed', [id]);
        const cooldown = settings.get().downloadCooldown;
        if (cooldown > 0 && i < pending.length - 1)
          await sleep(cooldown * 1000);
      }
      ctx.progress(
        pending.length,
        failed ? `${failed} chapter(s) failed` : 'Finished',
      );
      send('library:updated');
    }
  };

  /** Settings → Downloads → Download ahead: queue the next chapters. */
  const downloadAhead = (chapterId: number) => {
    const s = settings.get();
    if (!s.downloadAhead) return;
    const chapter = db.getChapter(chapterId);
    const novel = chapter && db.getNovel(chapter.novelId);
    if (!chapter || !novel) return;
    if (s.downloadAheadLibraryOnly && !novel.inLibrary) return;
    const all = db.getChapters(novel.id);
    const at = all.findIndex(c => c.id === chapterId);
    if (at < 0) return;
    const ahead = all
      .slice(at + 1)
      .filter(c => !(s.downloadAheadSkipRead && !c.unread))
      .slice(0, Math.max(1, Math.min(50, s.downloadAheadCount)))
      .map(c => c.id);
    queueDownloads(ahead, `Next chapters: ${novel.name}`);
  };

  /** Checks library novels for new chapters (Updates screen). */
  const updateLibrary = (categoryId?: number) => {
    if (tasks.has('update')) return;
    const s = settings.get();
    let novels = db.getLibrary();
    if (categoryId !== undefined) {
      novels = novels.filter(n => n.categoryIds.includes(categoryId));
    } else {
      if (s.updateIncludeCategories.length)
        novels = novels.filter(n =>
          n.categoryIds.some(c => s.updateIncludeCategories.includes(c)),
        );
      novels = novels.filter(
        n => !n.categoryIds.some(c => s.updateExcludeCategories.includes(c)),
      );
    }
    if (s.updateSkipCompleted)
      novels = novels.filter(n => !/complet/i.test(n.status ?? ''));
    if (s.updateSkipUnread) novels = novels.filter(n => n.chaptersUnread === 0);
    if (s.updateSkipNotStarted)
      novels = novels.filter(n => n.chaptersUnread < n.totalChapters);
    const title =
      categoryId !== undefined
        ? `Updating ${
            db.getCategories().find(c => c.id === categoryId)?.name ??
            'category'
          }`
        : 'Updating library';
    tasks.add('update', title, novels.length, async ctx => {
      let found = 0;
      let failed = 0;
      const fresh: number[] = [];
      for (const [i, n] of novels.entries()) {
        ctx.progress(i, n.name);
        try {
          const r = await library.updateNovel(n.id);
          found += r.newChapterIds.length;
          fresh.push(...r.newChapterIds);
          if (r.newChapterIds.length) send('library:updated');
        } catch {
          failed++;
        }
      }
      settings.set({ lastLibraryUpdate: new Date().toISOString() });
      ctx.progress(
        novels.length,
        `${found} new chapter${found === 1 ? '' : 's'}` +
          (failed ? `, ${failed} novel(s) failed` : ''),
      );
      send('library:updated');
      if (settings.get().autoDownloadNew && fresh.length)
        queueDownloads(fresh, 'New chapters');
    });
  };

  // ---------- app updates ----------
  const updater = new Updater(s => send('update:state', s));
  updater.setAutomatic(settings.get().autoUpdate);
  settings.onChange((s, patch) => {
    if (patch.autoUpdate !== undefined) updater.setAutomatic(s.autoUpdate);
  });

  // ---------- extension updates ----------
  let pluginUpdateCount = 0;
  const countPluginUpdates = () => {
    pluginUpdateCount = availableCache
      ? plugins.listInstalled(availableCache.plugins).filter(p => p.hasUpdate)
          .length
      : 0;
    send('plugins:updates', pluginUpdateCount);
    return pluginUpdateCount;
  };
  const checkPluginUpdates = async () => {
    const urls = db
      .listRepositories()
      .filter(r => r.enabled)
      .map(r => r.url);
    availableCache = await plugins.fetchRepositories(urls);
    if (settings.get().autoUpdatePlugins) {
      const byId = new Map(availableCache.plugins.map(p => [p.id, p]));
      for (const p of plugins.listInstalled(availableCache.plugins)) {
        const item = p.hasUpdate && byId.get(p.id);
        if (!item) continue;
        try {
          await plugins.install(item);
          sync.changed();
        } catch (e) {
          console.error(`extension update ${p.id} failed`, e);
        }
      }
    }
    return countPluginUpdates();
  };
  const PLUGIN_CHECK_MS = 12 * 3600 * 1000;
  setTimeout(() => {
    if (settings.get().checkPluginUpdates)
      checkPluginUpdates().catch(e => console.warn('extension check', e));
  }, 30 * 1000);
  setInterval(() => {
    if (settings.get().checkPluginUpdates)
      checkPluginUpdates().catch(e => console.warn('extension check', e));
  }, PLUGIN_CHECK_MS);

  // ---------- continue where another device left off ----------
  // The newest history entry, when it isn't the last chapter opened here,
  // was read on another device.
  const meta = synced.store;
  if (meta.getMeta('lastLocalChapter') === null) {
    // First run with this feature: what's in history now isn't news.
    const top = db.getHistory(1)[0];
    meta.setMeta('lastLocalChapter', String(top?.chapterId ?? 0));
  }
  let lastOffered = 0;
  const continueHint = (): ContinueHint | null => {
    if (!settings.get().continuePrompt) return null;
    const top = db.getHistory(1)[0];
    if (!top) return null;
    const id = top.chapterId;
    if (
      String(id) === meta.getMeta('lastLocalChapter') ||
      String(id) === meta.getMeta('continueDismissed')
    )
      return null;
    return {
      chapterId: id,
      chapterName: top.chapterName,
      novelId: top.novelId,
      novelName: top.novelName,
      pluginId: top.pluginId,
      cover: top.cover ?? null,
      progress: top.progress ?? null,
    };
  };
  function offerContinue() {
    const hint = continueHint();
    if (hint && hint.chapterId !== lastOffered) {
      lastOffered = hint.chapterId;
      send('sync:continue', hint);
    }
  }

  // ---------- automatic backups ----------
  const AUTO_BACKUP_PREFIX = 'LNReader-auto-backup-';
  const backupFolder = () =>
    settings.get().backupFolder ||
    join(app.getPath('documents'), 'LNReader Backups');
  const backupNow = () => {
    const dir = backupFolder();
    mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const file = exportBackup(
      join(dir, `${AUTO_BACKUP_PREFIX}${stamp}.zip`),
      db,
      plugins,
      pluginsDir,
      app.getVersion(),
    );
    settings.set({ lastAutoBackup: new Date().toISOString() });
    // Keep the newest few automatic backups (names sort by date).
    const keep = Math.max(1, settings.get().backupKeep);
    const old = readdirSync(dir)
      .filter(n => n.startsWith(AUTO_BACKUP_PREFIX) && n.endsWith('.zip'))
      .sort()
      .reverse()
      .slice(keep);
    for (const n of old) rmSync(join(dir, n), { force: true });
    return file;
  };
  const backupIfDue = () => {
    const { autoBackup, lastAutoBackup } = settings.get();
    if (autoBackup === 'off') return;
    const every = (autoBackup === 'daily' ? 1 : 7) * 24 * 3600 * 1000;
    const last = lastAutoBackup ? Date.parse(lastAutoBackup) : 0;
    if (Date.now() - last < every) return;
    try {
      backupNow();
    } catch (e) {
      console.error('automatic backup failed', e);
    }
  };
  setTimeout(backupIfDue, 60 * 1000);
  setInterval(backupIfDue, 3600 * 1000);

  // Library updates on launch and every N hours while the app is open.
  setTimeout(() => {
    if (settings.get().updateOnLaunch) updateLibrary();
  }, 5000);
  setInterval(() => {
    const { autoUpdateHours, lastLibraryUpdate } = settings.get();
    if (!autoUpdateHours) return;
    const last = lastLibraryUpdate ? Date.parse(lastLibraryUpdate) : 0;
    if (Date.now() - last >= autoUpdateHours * 3600 * 1000) updateLibrary();
  }, 10 * 60 * 1000);

  // Covers and chapter images: fetched here so each source gets the headers
  // (Referer, cookies...) its plugin asks for.
  protocol.handle('lnimg', async request => {
    const params = new URL(request.url).searchParams;
    const url = params.get('u') ?? '';
    const pluginId = params.get('p') ?? '';
    if (url.startsWith('file:')) {
      // Only files inside the app's data folder (covers saved there); the
      // path is resolved first so ".." can't step outside it.
      let file: string;
      try {
        file = resolve(fileURLToPath(url));
      } catch {
        return new Response(null, { status: 400 });
      }
      const rel = relative(resolve(dataDir), file);
      if (!rel || rel.startsWith('..') || isAbsolute(rel))
        return new Response(null, { status: 403 });
      return net.fetch(pathToFileURL(file).toString());
    }
    if (!/^https?:/.test(url)) return new Response(null, { status: 400 });
    let headers: Record<string, string> = {};
    try {
      if (pluginId)
        headers = {
          ...((await plugins.get(pluginId)).imageRequestInit?.headers ?? {}),
        };
    } catch {
      // plugin not installed: plain request
    }
    return session.defaultSession.fetch(url, { headers });
  });

  const api: Api = {
    async listAvailablePlugins() {
      const urls = db
        .listRepositories()
        .filter(r => r.enabled)
        .map(r => r.url);
      availableCache = await plugins.fetchRepositories(urls);
      return availableCache;
    },
    async listInstalledPlugins() {
      return plugins.listInstalled(availableCache?.plugins);
    },
    async installPlugin(item) {
      const installed = await plugins.install(item);
      sync.changed();
      countPluginUpdates();
      return installed;
    },
    async uninstallPlugin(id) {
      plugins.uninstall(id);
      sync.changed();
      countPluginUpdates();
    },
    popularNovels: async (id, page, latest) => {
      const p = await plugins.get(id);
      return p.popularNovels(page, {
        showLatestNovels: latest,
        filters: p.filters,
      });
    },
    searchNovels: async (id, term, page) =>
      (await plugins.get(id)).searchNovels(term, page),
    async openInBrowser(id, path) {
      const url = path
        ? await plugins.resolveUrl(id, path, true)
        : (await plugins.get(id)).site;
      if (!url) throw new Error('This source has no website address.');
      openSiteWindow(url, id, mainWindow ?? undefined);
    },

    listRepositories: async () => db.listRepositories(),
    async addRepository(url) {
      if (!/^https?:\/\/.+/.test(url))
        throw new Error('Enter a full http(s) URL to a plugins.min.json file');
      db.addRepository(url.trim());
      sync.changed();
    },
    async removeRepository(id) {
      db.removeRepository(id);
      sync.changed();
    },

    getLibrary: async () => db.getLibrary(),
    getCategories: async () => db.getCategories(),
    async addCategory(name) {
      if (name.trim()) db.ensureCategory(name.trim());
    },
    async deleteCategory(id) {
      db.deleteCategory(id);
    },
    async setNovelCategories(novelId, ids) {
      db.setNovelCategories(novelId, ids);
      await track(() => synced.recordNovel(novelId, ['categories']));
    },
    openNovel: (pluginId, path) => library.openNovel(pluginId, path),
    getNovel: async id => db.getNovel(id),
    refreshNovel: id => library.refreshNovel(id),
    async setInLibrary(id, inLibrary) {
      db.setInLibrary(id, inLibrary);
      await track(() => synced.recordNovel(id, ['inLibrary', 'categories']));
    },
    getChapters: async novelId => db.getChapters(novelId),
    async markChapters(ids, read) {
      db.markChapters(ids, read);
      await track(() =>
        synced.recordChapters(ids, ['unread', 'progress', 'readTime']),
      );
    },
    async toggleBookmark(id) {
      db.toggleBookmark(id);
      await track(() => synced.recordChapters([id], ['bookmark']));
    },
    getHistory: async () => db.getHistory(),

    async getChapterContent(id) {
      const content = await library.getChapterContent(id);
      meta.setMeta('lastLocalChapter', String(id));
      try {
        downloadAhead(id);
      } catch (e) {
        console.error('download ahead failed', e);
      }
      return content;
    },
    async saveProgress(id, progress) {
      // Incognito mode: reading leaves no history or progress.
      if (settings.get().incognito) return;
      const before = db.getChapter(id);
      db.saveProgress(id, progress, settings.get().reader.markReadAt);
      const after = db.getChapter(id);
      // Opening a chapter or moving forward is a change worth syncing.
      if (
        before &&
        after &&
        (before.progress !== after.progress ||
          before.unread !== after.unread ||
          !before.readTime)
      ) {
        const finished = before.unread && !after.unread;
        await track(
          () => synced.recordChapters([id], ['unread', 'progress', 'readTime']),
          !finished,
        );
      }
    },
    downloadChapters: ids => library.downloadChapters(ids),

    async updateLibrary(categoryId) {
      updateLibrary(categoryId);
    },
    getUpdates: async () => db.getUpdates(),
    async clearUpdates() {
      db.clearUpdates();
    },
    getTasks: async () => tasks.list(),
    async cancelTask(id) {
      tasks.cancel(id);
    },
    async clearFinishedTasks() {
      tasks.clearFinished();
    },
    async queueDownloads(ids, title) {
      queueDownloads(ids, title);
    },
    getDownloads: async () => db.getDownloads(),
    async deleteDownloads(ids) {
      for (const id of ids) library.deleteDownload(id);
    },
    async deleteNovelDownloads(novelId) {
      for (const id of db.downloadedChapterIds(novelId))
        library.deleteDownload(id);
    },
    async deleteReadDownloads() {
      const ids = db.downloadedChapterIds(undefined, true);
      for (const id of ids) library.deleteDownload(id);
      return ids.length;
    },

    async renameCategory(id, name) {
      if (name.trim()) db.renameCategory(id, name.trim());
    },
    async moveCategory(id, direction) {
      db.moveCategory(id, direction);
    },

    getSettings: async () => settings.get(),
    setSettings: async patch => settings.set(patch),
    getStats: async () => db.getStats(),
    async addReadingTime(chapterId, seconds) {
      const s = settings.get();
      if (s.timeTracking && !s.incognito && seconds > 0 && seconds < 3600) {
        db.addReadingTime(chapterId, seconds);
        await track(() => synced.recordTime(chapterId), true);
      }
    },
    async clearCachedNovels() {
      const removed = db.deleteNonLibraryNovels();
      for (const n of removed) library.deleteNovelFiles(n.pluginId, n.id);
      return removed.length;
    },
    async reindexDatabase() {
      db.reindex();
    },
    async clearWebData() {
      await session.defaultSession.clearStorageData();
      await session.defaultSession.clearCache();
    },
    async openDataFolder() {
      await shell.openPath(dataDir);
    },
    async openLogFolder() {
      await shell.openPath(logDir(dataDir));
    },
    getUpdateState: async () => updater.current,
    checkForUpdates: () => updater.check(),
    async installUpdate() {
      updater.install();
    },
    checkPluginUpdates: () => checkPluginUpdates(),
    getPluginUpdateCount: async () => pluginUpdateCount,
    getContinueHint: async () => continueHint(),
    async dismissContinueHint(chapterId) {
      meta.setMeta('continueDismissed', String(chapterId));
    },
    async chooseBackupFolder() {
      const res = await dialog.showOpenDialog(mainWindow!, {
        title: 'Folder for automatic backups',
        defaultPath: backupFolder(),
        properties: ['openDirectory', 'createDirectory'],
      });
      if (res.canceled || !res.filePaths[0]) return null;
      settings.set({ backupFolder: res.filePaths[0] });
      return res.filePaths[0];
    },
    backupNow: async () => backupNow(),
    async openBackupFolder() {
      mkdirSync(backupFolder(), { recursive: true });
      await shell.openPath(backupFolder());
    },
    getBackupFolder: async () => backupFolder(),
    getAppInfo: async () => ({
      version: app.getVersion(),
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      dataDir,
    }),
    async openExternal(url) {
      if (/^https?:\/\//.test(url)) await shell.openExternal(url);
    },

    async importBackup() {
      const res = await dialog.showOpenDialog(mainWindow!, {
        title: 'Import LNReader backup',
        filters: [{ name: 'LNReader backup', extensions: ['zip'] }],
        properties: ['openFile'],
      });
      if (res.canceled || !res.filePaths[0]) return null;
      const result = await importBackup(res.filePaths[0], db, library, plugins);
      // Imported reading history joins sync with its real timestamps.
      if (synced.enabled) await track(() => synced.seed());
      return result;
    },
    async exportBackup() {
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
      const res = await dialog.showSaveDialog(mainWindow!, {
        title: 'Export backup for LNReader (Android)',
        defaultPath: `lnreader-desktop-backup-${stamp}.zip`,
        filters: [{ name: 'LNReader backup', extensions: ['zip'] }],
      });
      if (res.canceled || !res.filePath) return null;
      return exportBackup(
        res.filePath,
        db,
        plugins,
        pluginsDir,
        app.getVersion(),
      );
    },

    getSyncStatus: async () => sync.status(),
    async setGoogleClient(id, secret) {
      sync.setGoogleClient(id, secret);
    },
    googleSignIn: () => sync.google.signIn(),
    async googleSignOut() {
      if (sync.mode === 'drive') sync.disable();
      sync.google.signOut();
    },
    async chooseSyncFolder() {
      const res = await dialog.showOpenDialog(mainWindow!, {
        title: 'Choose a sync folder (shared with your other devices)',
        properties: ['openDirectory', 'createDirectory'],
      });
      return res.canceled ? null : res.filePaths[0] ?? null;
    },
    enableSync: (mode, folder) => sync.enable(mode, folder),
    async disableSync() {
      sync.disable();
    },
    syncNow: () => sync.syncNow(),
    connectGoogle: () => sync.connectGoogle(),
    async dismissSyncPrompt() {
      sync.dismissPrompt();
    },
    async syncSoon() {
      sync.soon();
    },
  };

  sync.start();
  let flushed = false;
  app.on('before-quit', e => {
    if (flushed) return;
    e.preventDefault();
    sync.stop();
    sync.flush().finally(() => {
      flushed = true;
      app.quit();
    });
  });

  // Every Api method becomes an IPC channel "api:<name>". Errors are passed
  // back as { error } so the renderer gets the plugin's message, not
  // Electron's wrapper text.
  for (const [name, fn] of Object.entries(api)) {
    ipcMain.handle(`api:${name}`, async (_e, ...args: unknown[]) => {
      try {
        return { ok: await (fn as (...a: unknown[]) => unknown)(...args) };
      } catch (e) {
        console.error(`api:${name}`, e);
        return { error: e instanceof Error ? e.message : String(e) };
      }
    });
  }

  app.on('will-quit', () => {
    plugins.host.destroy();
    db.close();
  });
  // The plugin sandbox is a hidden window, so closing the main window
  // quits explicitly instead of waiting for "all windows closed".
  createWindow(() => app.quit());
});
