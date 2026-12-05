// Types shared by the main process (Node) and the renderer (React).
// Field names deliberately match LNReader's database and backup format.
import type { AppSettings } from './settings';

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

export interface UpdateEntry {
  chapterId: number;
  chapterName: string;
  updatedTime: string;
  unread: boolean;
  isDownloaded: boolean;
  bookmark: boolean;
  novelId: number;
  novelName: string;
  pluginId: string;
  path: string;
  cover: string | null;
}

export interface DownloadGroup {
  novelId: number;
  novelName: string;
  pluginId: string;
  path: string;
  cover: string | null;
  chapters: number;
  read: number;
}

/** Daily reading time (ms), on all synced devices. */
export interface ReadingSummary {
  todayMs: number;
  last7Ms: number;
  last30Ms: number;
  /** One entry per day, oldest first, ending today. */
  days: { day: string; ms: number }[];
  /** Days in a row with at least a minute of reading (today may be pending). */
  streak: number;
  bestStreak: number;
  /** First day in the log, or null before anything was logged. */
  since: string | null;
}

export interface Stats {
  novels: number;
  chaptersTotal: number;
  chaptersRead: number;
  chaptersUnread: number;
  chaptersDownloaded: number;
  sources: number;
  /** Seconds spent in the reader, on all synced devices. */
  timeSpent: number;
  reading: ReadingSummary;
  statuses: { name: string; count: number }[];
  genres: { name: string; count: number }[];
  bySource: { name: string; count: number }[];
}

export interface Task {
  id: number;
  kind: 'update' | 'download';
  title: string;
  done: number;
  total: number;
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  detail?: string;
}

export interface AppInfo {
  version: string;
  electron: string;
  chrome: string;
  dataDir: string;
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

/** Self-update state (Windows installer builds only). */
export interface UpdateState {
  status:
    | 'idle'
    | 'checking'
    | 'none'
    | 'downloading'
    | 'ready'
    | 'error'
    | 'unsupported';
  version?: string;
  percent?: number;
  error?: string;
}

/** A chapter another device read more recently than anything on this PC. */
export interface ContinueHint {
  chapterId: number;
  chapterName: string;
  novelId: number;
  novelName: string;
  pluginId: string;
  cover: string | null;
  progress: number | null;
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

  // updates, downloads, tasks
  /** Queues a library update; only novels in categoryId when given. */
  updateLibrary(categoryId?: number): Promise<void>;
  getUpdates(): Promise<UpdateEntry[]>;
  clearUpdates(): Promise<void>;
  getTasks(): Promise<Task[]>;
  cancelTask(id: number): Promise<void>;
  clearFinishedTasks(): Promise<void>;
  /** Queues chapter downloads in the task queue. */
  queueDownloads(chapterIds: number[], title: string): Promise<void>;
  getDownloads(): Promise<DownloadGroup[]>;
  deleteDownloads(chapterIds: number[]): Promise<void>;
  deleteNovelDownloads(novelId: number): Promise<void>;
  /** Deletes downloaded files of chapters already read. Returns how many. */
  deleteReadDownloads(): Promise<number>;

  // categories
  renameCategory(id: number, name: string): Promise<void>;
  moveCategory(id: number, direction: -1 | 1): Promise<void>;

  // settings, stats, advanced
  getSettings(): Promise<AppSettings>;
  setSettings(patch: Partial<AppSettings>): Promise<AppSettings>;
  getStats(): Promise<Stats>;
  addReadingTime(chapterId: number, seconds: number): Promise<void>;
  /** Removes novels (and their downloads) that aren't in the library. */
  clearCachedNovels(): Promise<number>;
  reindexDatabase(): Promise<void>;
  clearWebData(): Promise<void>;
  openDataFolder(): Promise<void>;
  /** Opens the folder with the error log (logs/main.log). */
  openLogFolder(): Promise<void>;
  getAppInfo(): Promise<AppInfo>;
  openExternal(url: string): Promise<void>;

  // reader
  getChapterContent(chapterId: number): Promise<ChapterContent>;
  saveProgress(chapterId: number, progress: number): Promise<void>;
  downloadChapters(ids: number[]): Promise<{ ok: number; failed: number }>;

  // backup
  importBackup(): Promise<ImportResult | null>;
  exportBackup(): Promise<string | null>;

  // app updates
  getUpdateState(): Promise<UpdateState>;
  checkForUpdates(): Promise<UpdateState>;
  /** Quits and installs a downloaded update. */
  installUpdate(): Promise<void>;

  // extension updates
  /** Re-checks the repositories; returns how many extensions have updates. */
  checkPluginUpdates(): Promise<number>;
  getPluginUpdateCount(): Promise<number>;

  // continue where another device left off
  getContinueHint(): Promise<ContinueHint | null>;
  dismissContinueHint(chapterId: number): Promise<void>;

  // automatic backups
  chooseBackupFolder(): Promise<string | null>;
  /** Saves a backup into the backup folder now; returns its path. */
  backupNow(): Promise<string>;
  openBackupFolder(): Promise<void>;
  /** The folder automatic backups go to. */
  getBackupFolder(): Promise<string>;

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
      /** Task queue changed (progress, new task...). */
      onTasksChanged(cb: (tasks: Task[]) => void): () => void;
      /** New chapters arrived from a library update. */
      onLibraryUpdated(cb: () => void): () => void;
      /** Chapters finished downloading (sent per chapter during a batch). */
      onChaptersDownloaded(cb: (chapterIds: number[]) => void): () => void;
      onUpdateState(cb: (s: UpdateState) => void): () => void;
      /** Number of installed extensions with an update. */
      onPluginUpdates(cb: (count: number) => void): () => void;
      /** Another device got further: offer to continue there. */
      onContinueHint(cb: (hint: ContinueHint) => void): () => void;
    };
  }
}
