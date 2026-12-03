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
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { AppSettings } from '@shared/settings';
import type { Api, PluginItem } from '@shared/types';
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

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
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
  const dataDir = app.getPath('userData');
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
    () => mainWindow?.webContents.send('sync:applied'),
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
            const item = rec.m as unknown as PluginItem;
            if (!item.url)
              throw new Error(`No download URL for extension ${rec.id}`);
            await plugins.install({ ...item, id: rec.id });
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

  /** Downloads chapters one by one in the task queue. */
  const queueDownloads = (ids: number[], title: string) => {
    const pending = ids.filter(id => !db.getChapter(id)?.isDownloaded);
    if (!pending.length) return;
    tasks.add('download', title, pending.length, async ctx => {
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
    });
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
      if (!url.startsWith(pathToFileURL(dataDir).toString())) {
        return new Response(null, { status: 403 });
      }
      return net.fetch(url);
    }
    if (!/^https?:/.test(url)) return new Response(null, { status: 400 });
    let headers: Record<string, string> = {};
    try {
      if (pluginId)
        headers = {
          ...(plugins.get(pluginId).imageRequestInit?.headers ?? {}),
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
      return installed;
    },
    async uninstallPlugin(id) {
      plugins.uninstall(id);
      sync.changed();
    },
    popularNovels: async (id, page, latest) => {
      const p = plugins.get(id);
      return p.popularNovels(page, {
        showLatestNovels: latest,
        filters: p.filters,
      });
    },
    searchNovels: async (id, term, page) =>
      plugins.get(id).searchNovels(term, page),
    async openInBrowser(id, path) {
      const url = path
        ? plugins.resolveUrl(id, path, true)
        : plugins.get(id).site;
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

    getChapterContent: id => library.getChapterContent(id),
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
      if (s.timeTracking && !s.incognito && seconds > 0 && seconds < 3600)
        db.addReadingTime(chapterId, seconds);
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

  app.on('will-quit', () => db.close());
  createWindow();
});

app.on('window-all-closed', () => app.quit());
