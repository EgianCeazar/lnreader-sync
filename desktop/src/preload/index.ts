import { contextBridge, ipcRenderer } from 'electron';

// Exposes window.api: every call goes to the "api:<name>" handler in the
// main process. The method list must match the Api interface in
// src/shared/types.ts.
const methods = [
  'listAvailablePlugins',
  'listInstalledPlugins',
  'installPlugin',
  'uninstallPlugin',
  'popularNovels',
  'searchNovels',
  'openInBrowser',
  'listRepositories',
  'addRepository',
  'removeRepository',
  'getLibrary',
  'getCategories',
  'addCategory',
  'deleteCategory',
  'setNovelCategories',
  'openNovel',
  'getNovel',
  'refreshNovel',
  'setInLibrary',
  'getChapters',
  'markChapters',
  'toggleBookmark',
  'getHistory',
  'getChapterContent',
  'saveProgress',
  'downloadChapters',
  'importBackup',
  'exportBackup',
  'getSyncStatus',
  'setGoogleClient',
  'googleSignIn',
  'googleSignOut',
  'chooseSyncFolder',
  'enableSync',
  'disableSync',
  'syncNow',
  'connectGoogle',
  'dismissSyncPrompt',
  'syncSoon',
  'updateLibrary',
  'getUpdates',
  'clearUpdates',
  'getTasks',
  'cancelTask',
  'clearFinishedTasks',
  'queueDownloads',
  'getDownloads',
  'deleteDownloads',
  'deleteNovelDownloads',
  'deleteReadDownloads',
  'renameCategory',
  'moveCategory',
  'getSettings',
  'setSettings',
  'getStats',
  'addReadingTime',
  'clearCachedNovels',
  'reindexDatabase',
  'clearWebData',
  'openDataFolder',
  'openLogFolder',
  'getUpdateState',
  'checkForUpdates',
  'installUpdate',
  'checkPluginUpdates',
  'getPluginUpdateCount',
  'getContinueHint',
  'dismissContinueHint',
  'chooseBackupFolder',
  'backupNow',
  'openBackupFolder',
  'getBackupFolder',
  'getAppInfo',
  'openExternal',
] as const;

const api: Record<string, (...args: unknown[]) => Promise<unknown>> = {};
for (const name of methods) {
  api[name] = async (...args) => {
    const res = (await ipcRenderer.invoke(`api:${name}`, ...args)) as {
      ok?: unknown;
      error?: string;
    };
    if (res.error !== undefined) throw new Error(res.error);
    return res.ok;
  };
}

const subscribe =
  (channel: string) =>
  (cb: (payload: unknown) => void): (() => void) => {
    const listener = (_e: unknown, payload: unknown) => cb(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  };

contextBridge.exposeInMainWorld('api', {
  ...api,
  onSyncApplied: subscribe('sync:applied'),
  onTasksChanged: subscribe('tasks:changed'),
  onLibraryUpdated: subscribe('library:updated'),
  onChaptersDownloaded: subscribe('downloads:changed'),
  onUpdateState: subscribe('update:state'),
  onPluginUpdates: subscribe('plugins:updates'),
  onContinueHint: subscribe('sync:continue'),
});
