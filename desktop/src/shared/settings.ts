// App settings: stored by the main process in settings.json (per device,
// not synced), read by both sides.

export type TabId = 'library' | 'updates' | 'history' | 'browse' | 'more';
export type NavPosition = 'left' | 'right' | 'top' | 'bottom';
export type NavStyle = 'full' | 'icons' | 'collapsible';
export type Density = 'compact' | 'normal' | 'comfortable';
export type LibraryDisplay = 'comfortable' | 'compact' | 'cover' | 'list';
export type LibrarySort =
  | 'alpha'
  | 'lastRead'
  | 'lastUpdated'
  | 'unread'
  | 'chapters';

export type ShortcutAction =
  | 'goLibrary'
  | 'goUpdates'
  | 'goHistory'
  | 'goBrowse'
  | 'goMore'
  | 'goSettings'
  | 'back'
  | 'search'
  | 'updateLibrary'
  | 'nextChapter'
  | 'prevChapter'
  | 'pageDown'
  | 'pageUp'
  | 'bookmark'
  | 'fullscreen'
  | 'readerSettings'
  | 'autoScroll'
  | 'readAloud';

export const SHORTCUT_LABELS: Record<ShortcutAction, string> = {
  goLibrary: 'Go to Library',
  goUpdates: 'Go to Updates',
  goHistory: 'Go to History',
  goBrowse: 'Go to Browse',
  goMore: 'Go to More',
  goSettings: 'Open Settings',
  back: 'Back',
  search: 'Search / filter',
  updateLibrary: 'Update library',
  nextChapter: 'Reader: next chapter',
  prevChapter: 'Reader: previous chapter',
  pageDown: 'Reader: scroll one page down',
  pageUp: 'Reader: scroll one page up',
  bookmark: 'Reader: bookmark chapter',
  fullscreen: 'Reader: fullscreen',
  readerSettings: 'Reader: show reader settings',
  autoScroll: 'Reader: start/stop auto-scroll',
  readAloud: 'Reader: start/stop reading aloud',
};

export const DEFAULT_SHORTCUTS: Record<ShortcutAction, string> = {
  goLibrary: 'Ctrl+1',
  goUpdates: 'Ctrl+2',
  goHistory: 'Ctrl+3',
  goBrowse: 'Ctrl+4',
  goMore: 'Ctrl+5',
  goSettings: 'Ctrl+,',
  back: 'Alt+ArrowLeft',
  search: 'Ctrl+F',
  updateLibrary: 'Ctrl+R',
  nextChapter: 'ArrowRight',
  prevChapter: 'ArrowLeft',
  pageDown: 'Space',
  pageUp: 'Shift+Space',
  bookmark: 'B',
  fullscreen: 'F11',
  readerSettings: 'S',
  autoScroll: 'A',
  readAloud: 'T',
};

export interface ReaderSettings {
  font: string;
  fontSize: number;
  lineHeight: number;
  paragraphSpacing: number;
  textAlign: 'left' | 'justify' | 'center';
  width: number;
  padding: number;
  bg: string;
  fg: string;
  /** Scroll freely, or move one screen per click/key ("pages"). */
  pageMode: 'scroll' | 'pages';
  /** Click the left/right edge of the text to go back/forward a screen. */
  tapToTurn: boolean;
  /** At the end of a chapter, scrolling on opens the next one. */
  scrollToNext: boolean;
  autoHideBars: boolean;
  showProgress: boolean;
  showClock: boolean;
  showSeekbar: boolean;
  autoScrollSpeed: number;
  removeExtraSpacing: boolean;
  /** Lines of text to remove from every chapter (one per line). */
  hideText: string;
  customCSS: string;
  ttsVoice: string;
  ttsRate: number;
  ttsPitch: number;
  /** Mark the chapter read when this far through it. */
  markReadAt: number;
}

export interface AppSettings {
  // Appearance
  themeId: string;
  themeMode: 'system' | 'light' | 'dark';
  amoled: boolean;
  accentColor: string;
  density: Density;
  uiScale: number;
  animations: boolean;
  dateFormat: 'relative' | 'short' | 'long' | 'iso';

  // Layout
  navPosition: NavPosition;
  navStyle: NavStyle;
  tabs: { id: TabId; visible: boolean }[];
  startTab: TabId;

  // Library
  libraryDisplay: LibraryDisplay;
  coverSize: number;
  unreadBadge: boolean;
  downloadBadge: boolean;
  categoryCounts: boolean;
  resumeButton: boolean;
  librarySort: LibrarySort;
  librarySortDesc: boolean;
  downloadedOnly: boolean;
  incognito: boolean;

  // Updates & downloads
  updateOnLaunch: boolean;
  autoUpdateHours: number;
  updateSkipCompleted: boolean;
  updateSkipUnread: boolean;
  updateSkipNotStarted: boolean;
  updateIncludeCategories: number[];
  updateExcludeCategories: number[];
  autoDownloadNew: boolean;
  downloadCooldown: number;
  /** While reading, keep the next chapters downloaded. */
  downloadAhead: boolean;
  downloadAheadCount: number;
  downloadAheadLibraryOnly: boolean;
  downloadAheadSkipRead: boolean;
  lastLibraryUpdate: string | null;
  /** Download app updates from GitHub in the background. */
  autoUpdate: boolean;
  /** Check repositories for extension updates (badge on Browse). */
  checkPluginUpdates: boolean;
  /** Install extension updates without asking. */
  autoUpdatePlugins: boolean;
  /** Offer to jump to a chapter another device read more recently. */
  continuePrompt: boolean;
  /** Save a backup zip on a schedule. */
  autoBackup: 'off' | 'daily' | 'weekly';
  /** Empty: DocumentsLNReader Backups. */
  backupFolder: string;
  /** Older automatic backups are deleted. */
  backupKeep: number;
  lastAutoBackup: string | null;

  // Novel
  chapterSortDesc: boolean;
  jumpToLastRead: boolean;

  // Reader
  reader: ReaderSettings;

  // Tracking
  timeTracking: boolean;

  // Advanced
  userAgent: string;
  doh: 'off' | 'cloudflare' | 'google' | 'adguard' | 'quad9';
  shortcuts: Record<ShortcutAction, string>;
}

export const DEFAULT_TABS: AppSettings['tabs'] = [
  { id: 'library', visible: true },
  { id: 'updates', visible: true },
  { id: 'history', visible: true },
  { id: 'browse', visible: true },
  { id: 'more', visible: true },
];

export const DEFAULT_READER: ReaderSettings = {
  font: '',
  fontSize: 19,
  lineHeight: 1.7,
  paragraphSpacing: 1,
  textAlign: 'left',
  width: 780,
  padding: 24,
  bg: '#292832',
  fg: '#cccccc',
  pageMode: 'scroll',
  tapToTurn: false,
  scrollToNext: true,
  autoHideBars: false,
  showProgress: true,
  showClock: false,
  showSeekbar: true,
  autoScrollSpeed: 40,
  removeExtraSpacing: false,
  hideText: '',
  customCSS: '',
  ttsVoice: '',
  ttsRate: 1,
  ttsPitch: 1,
  markReadAt: 97,
};

export const DEFAULT_SETTINGS: AppSettings = {
  themeId: 'default',
  themeMode: 'dark',
  amoled: false,
  accentColor: '',
  density: 'normal',
  uiScale: 1,
  animations: true,
  dateFormat: 'relative',

  navPosition: 'left',
  navStyle: 'full',
  tabs: DEFAULT_TABS,
  startTab: 'library',

  libraryDisplay: 'comfortable',
  coverSize: 150,
  unreadBadge: true,
  downloadBadge: false,
  categoryCounts: true,
  resumeButton: true,
  librarySort: 'alpha',
  librarySortDesc: false,
  downloadedOnly: false,
  incognito: false,

  updateOnLaunch: false,
  autoUpdateHours: 0,
  updateSkipCompleted: true,
  updateSkipUnread: false,
  updateSkipNotStarted: false,
  updateIncludeCategories: [],
  updateExcludeCategories: [],
  autoDownloadNew: false,
  downloadCooldown: 1,
  downloadAhead: false,
  downloadAheadCount: 5,
  downloadAheadLibraryOnly: true,
  downloadAheadSkipRead: true,
  lastLibraryUpdate: null,
  autoUpdate: true,
  checkPluginUpdates: true,
  autoUpdatePlugins: false,
  continuePrompt: true,
  autoBackup: 'weekly',
  backupFolder: '',
  backupKeep: 5,
  lastAutoBackup: null,

  chapterSortDesc: false,
  jumpToLastRead: true,

  reader: DEFAULT_READER,

  timeTracking: true,

  userAgent: '',
  doh: 'off',
  shortcuts: DEFAULT_SHORTCUTS,
};

/** Fills in anything missing (new settings in an update, a hand-edited file). */
export function withDefaults(s: Partial<AppSettings> | null): AppSettings {
  const merged = { ...DEFAULT_SETTINGS, ...(s ?? {}) };
  merged.reader = { ...DEFAULT_READER, ...(s?.reader ?? {}) };
  merged.shortcuts = { ...DEFAULT_SHORTCUTS, ...(s?.shortcuts ?? {}) };
  // Keep the user's tab order, add tabs that didn't exist yet.
  const known = (s?.tabs ?? []).filter(t =>
    DEFAULT_TABS.some(d => d.id === t.id),
  );
  merged.tabs = [
    ...known,
    ...DEFAULT_TABS.filter(d => !known.some(t => t.id === d.id)),
  ];
  return merged;
}
