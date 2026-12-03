// Types shared by the main process (Node) and the renderer (React).
// Field names deliberately match LNReader's database and backup format.

export interface PluginItem {
  id: string;
  name: string;
  site: string;
  lang: string;
  version: string;
  url: string;
  iconUrl: string;
  customJS?: string;
  customCSS?: string;
  hasSettings?: boolean;
}

export interface InstalledPlugin extends PluginItem {
  hasUpdate?: boolean;
  /** Plugin defines browse filters (shown in the browse screen). */
  hasFilters?: boolean;
}

export interface NovelItem {
  name: string;
  path: string;
  cover?: string;
}

export interface Category {
  id: number;
  name: string;
  sort: number | null;
}

export interface Novel {
  id: number;
  path: string;
  pluginId: string;
  name: string;
  cover: string | null;
  summary: string | null;
  author: string | null;
  artist: string | null;
  status: string | null;
  genres: string | null;
  inLibrary: boolean;
  isLocal: boolean;
  totalPages: number;
  lastReadAt: string | null;
  lastUpdatedAt: string | null;
}

export interface LibraryNovel extends Novel {
  totalChapters: number;
  chaptersUnread: number;
  chaptersDownloaded: number;
  categoryIds: number[];
}

export interface Chapter {
  id: number;
  novelId: number;
  path: string;
  name: string;
  releaseTime: string | null;
  bookmark: boolean;
  unread: boolean;
  readTime: string | null;
  isDownloaded: boolean;
  updatedTime: string | null;
  chapterNumber: number | null;
  page: string;
  position: number;
  progress: number | null;
  scanlator: string | null;
  timeSpent: number;
}

export interface Repository {
  id: number;
  url: string;
  enabled: boolean;
}

export interface ChapterContent {
  chapter: Chapter;
  html: string;
  prevId: number | null;
  nextId: number | null;
  customCSS: string | null;
}

export interface ImportResult {
  novels: number;
  chapters: number;
  categories: number;
  failedNovels: number;
  pluginsInstalled: number;
  pluginsFailed: string[];
}

export interface HistoryEntry {
  chapterId: number;
  chapterName: string;
  readTime: string;
  progress: number | null;
  novelId: number;
  novelName: string;
  pluginId: string;
  cover: string | null;
}

export interface SyncStatus {
  enabled: boolean;
  mode: 'drive' | 'folder' | null;
  folder: string | null;
  googleEmail: string | null;
  googleSignedIn: boolean;
  googleClientId: string | null;
  /** This build ships its own Google client: users only need to sign in. */
  builtInClient: boolean;
  /** The first-launch "turn on sync?" prompt was answered. */
  promptDismissed: boolean;
  lastSync: string | null;
  lastError: string | null;
  pending: number;
  syncing: boolean;
}

export interface SyncRunResult {
  pulledFiles: number;
  appliedFields: number;
  pushedRecords: number;
  devices: string[];
}

/** Everything the renderer may call. Implemented in src/main/index.ts. */
export interface Api {
  // plugins
  listAvailablePlugins(): Promise<{ plugins: PluginItem[]; failed: string[] }>;
  listInstalledPlugins(): Promise<InstalledPlugin[]>;
  installPlugin(item: PluginItem): Promise<InstalledPlugin>;
  uninstallPlugin(id: string): Promise<void>;
  popularNovels(
    pluginId: string,
    page: number,
    latest: boolean,
  ): Promise<NovelItem[]>;
  searchNovels(
    pluginId: string,
    term: string,
    page: number,
  ): Promise<NovelItem[]>;
  openInBrowser(pluginId: string, path?: string): Promise<void>;

  // repositories
  listRepositories(): Promise<Repository[]>;
  addRepository(url: string): Promise<void>;
  removeRepository(id: number): Promise<void>;

  // library
  getLibrary(): Promise<LibraryNovel[]>;
  getCategories(): Promise<Category[]>;
  addCategory(name: string): Promise<void>;
  deleteCategory(id: number): Promise<void>;
  setNovelCategories(novelId: number, categoryIds: number[]): Promise<void>;
  /** Fetches the novel from its source (if needed) and stores it. */
  openNovel(pluginId: string, path: string): Promise<Novel>;
  getNovel(id: number): Promise<Novel | null>;
  refreshNovel(id: number): Promise<Novel>;
  setInLibrary(id: number, inLibrary: boolean): Promise<void>;
  getChapters(novelId: number): Promise<Chapter[]>;
  markChapters(ids: number[], read: boolean): Promise<void>;
  toggleBookmark(id: number): Promise<void>;
  getHistory(): Promise<HistoryEntry[]>;

  // reader
  getChapterContent(chapterId: number): Promise<ChapterContent>;
  saveProgress(chapterId: number, progress: number): Promise<void>;
  downloadChapters(ids: number[]): Promise<{ ok: number; failed: number }>;

  // backup
  importBackup(): Promise<ImportResult | null>;
  exportBackup(): Promise<string | null>;

  // sync
  getSyncStatus(): Promise<SyncStatus>;
  setGoogleClient(clientId: string, clientSecret: string): Promise<void>;
  googleSignIn(): Promise<string>;
  googleSignOut(): Promise<void>;
  chooseSyncFolder(): Promise<string | null>;
  enableSync(mode: 'drive' | 'folder', folder?: string): Promise<SyncRunResult>;
  disableSync(): Promise<void>;
  syncNow(): Promise<SyncRunResult>;
  /** Signs in with Google if needed and turns on Drive sync. */
  connectGoogle(): Promise<SyncRunResult>;
  dismissSyncPrompt(): Promise<void>;
  /** Sends local changes in a couple of seconds (e.g. after leaving a chapter). */
  syncSoon(): Promise<void>;
}

declare global {
  interface Window {
    api: Api & {
      /** Called when another device's changes were applied. Returns an unsubscribe function. */
      onSyncApplied(cb: () => void): () => void;
    };
  }
}
