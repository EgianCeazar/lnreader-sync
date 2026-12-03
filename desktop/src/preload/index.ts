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

contextBridge.exposeInMainWorld('api', {
  ...api,
  onSyncApplied(cb: () => void) {
    const listener = () => cb();
    ipcRenderer.on('sync:applied', listener);
    return () => ipcRenderer.removeListener('sync:applied', listener);
  },
});
