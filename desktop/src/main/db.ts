// SQLite storage. Table and column names mirror LNReader's schema
// (src/database/schema in the Android app) so backups and, later, sync
// records map one-to-one.
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type {
  Category,
  Chapter,
  DownloadGroup,
  HistoryEntry,
  LibraryNovel,
  Novel,
  ReadingSummary,
  Repository,
  Stats,
  UpdateEntry,
} from '@shared/types';

export const DEFAULT_CATEGORY_ID = 1;
/** A day counts towards the reading streak once this much was read (as on the phone). */
const STREAK_MIN_MS = 60 * 1000;

/** Local calendar day, YYYY-MM-DD (as ReadingDay stores it). */
export const localDayKey = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
export const DEFAULT_REPOSITORY =
  'https://raw.githubusercontent.com/lnreader/lnreader-plugins/plugins/v3.0.0/.dist/plugins.min.json';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS Category (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  sort INTEGER
);
CREATE TABLE IF NOT EXISTS Novel (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  path TEXT NOT NULL,
  pluginId TEXT NOT NULL,
  name TEXT NOT NULL,
  cover TEXT,
  summary TEXT,
  author TEXT,
  artist TEXT,
  status TEXT DEFAULT 'Unknown',
  genres TEXT,
  inLibrary INTEGER DEFAULT 0,
  isLocal INTEGER DEFAULT 0,
  totalPages INTEGER DEFAULT 0,
  lastReadAt TEXT,
  lastUpdatedAt TEXT,
  fetchInterval INTEGER DEFAULT 0,
  nextUpdate TEXT,
  UNIQUE(path, pluginId)
);
CREATE TABLE IF NOT EXISTS Chapter (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  novelId INTEGER NOT NULL REFERENCES Novel(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  name TEXT NOT NULL,
  releaseTime TEXT,
  bookmark INTEGER DEFAULT 0,
  unread INTEGER DEFAULT 1,
  readTime TEXT,
  isDownloaded INTEGER DEFAULT 0,
  updatedTime TEXT,
  chapterNumber REAL,
  page TEXT DEFAULT '1',
  position INTEGER DEFAULT 0,
  progress INTEGER,
  scanlator TEXT,
  timeSpent INTEGER DEFAULT 0,
  UNIQUE(novelId, path)
);
CREATE INDEX IF NOT EXISTS chapterNovelIdIndex ON Chapter(novelId, position, page, id);
CREATE TABLE IF NOT EXISTS NovelCategory (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  novelId INTEGER NOT NULL REFERENCES Novel(id) ON DELETE CASCADE,
  categoryId INTEGER NOT NULL REFERENCES Category(id) ON DELETE CASCADE,
  UNIQUE(novelId, categoryId)
);
-- Reading time per local day and novel (ms), as on the phone; synced.
CREATE TABLE IF NOT EXISTS ReadingDay (
  day TEXT NOT NULL,
  novelId INTEGER NOT NULL,
  ms INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, novelId)
);
CREATE TABLE IF NOT EXISTS Repository (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  url TEXT NOT NULL UNIQUE,
  enabled INTEGER NOT NULL DEFAULT 1
);
INSERT OR IGNORE INTO Category (id, name, sort) VALUES (1, 'Default', 1), (2, 'Local', 2);
`;

type Row = Record<string, unknown>;

const bool = (v: unknown) => v === 1 || v === true;

const toNovel = (r: Row): Novel => ({
  id: r.id as number,
  path: r.path as string,
  pluginId: r.pluginId as string,
  name: r.name as string,
  cover: (r.cover as string) ?? null,
  summary: (r.summary as string) ?? null,
  author: (r.author as string) ?? null,
  artist: (r.artist as string) ?? null,
  status: (r.status as string) ?? null,
  genres: (r.genres as string) ?? null,
  inLibrary: bool(r.inLibrary),
  isLocal: bool(r.isLocal),
  totalPages: (r.totalPages as number) ?? 0,
  lastReadAt: (r.lastReadAt as string) ?? null,
  lastUpdatedAt: (r.lastUpdatedAt as string) ?? null,
});

export const toChapter = (r: Row): Chapter => ({
  id: r.id as number,
  novelId: r.novelId as number,
  path: r.path as string,
  name: r.name as string,
  releaseTime: (r.releaseTime as string) ?? null,
  bookmark: bool(r.bookmark),
  unread: bool(r.unread),
  readTime: (r.readTime as string) ?? null,
  isDownloaded: bool(r.isDownloaded),
  updatedTime: (r.updatedTime as string) ?? null,
  chapterNumber: (r.chapterNumber as number) ?? null,
  page: (r.page as string) ?? '1',
  position: (r.position as number) ?? 0,
  progress: (r.progress as number) ?? null,
  scanlator: (r.scanlator as string) ?? null,
  timeSpent: (r.timeSpent as number) ?? 0,
});

/** SQLite wants numbers, not booleans; undefined becomes NULL. */
const v = (x: unknown): SQLInputValue => {
  if (x === undefined) return null;
  if (typeof x === 'boolean') return x ? 1 : 0;
  return x as SQLInputValue;
};

export interface NovelUpsert {
  path: string;
  pluginId: string;
  name: string;
  cover?: string | null;
  summary?: string | null;
  author?: string | null;
  artist?: string | null;
  status?: string | null;
  genres?: string | null;
  totalPages?: number | null;
  inLibrary?: boolean | null;
}

export interface ChapterUpsert {
  path: string;
  name: string;
  releaseTime?: string | null;
  chapterNumber?: number | null;
  page?: string | null;
  position?: number | null;
  scanlator?: string | null;
  // Reading state: only present when importing from a backup.
  bookmark?: boolean | null;
  unread?: boolean | null;
  readTime?: string | null;
  progress?: number | null;
  timeSpent?: number | null;
  updatedTime?: string | null;
}

export class Db {
  private db: DatabaseSync;

  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    this.db.exec(SCHEMA);
    this.migrate();
    this.db
      .prepare('INSERT OR IGNORE INTO Repository (url, enabled) VALUES (?, 1)')
      .run(DEFAULT_REPOSITORY);
  }

  close() {
    this.db.close();
  }

  private migrate() {
    const version =
      (this.get('PRAGMA user_version')?.user_version as number) ?? 0;
    if (version < 1) {
      // Older builds stamped every fetched chapter as "updated"; the Updates
      // screen should only list chapters found by a library update.
      this.db.exec('UPDATE Chapter SET updatedTime = NULL');
      this.db.exec('PRAGMA user_version = 1');
    }
  }

  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  private all(sql: string, ...params: unknown[]): Row[] {
    return this.db.prepare(sql).all(...params.map(v)) as Row[];
  }
  private get(sql: string, ...params: unknown[]): Row | undefined {
    return this.db.prepare(sql).get(...params.map(v)) as Row | undefined;
  }
  private run(sql: string, ...params: unknown[]) {
    return this.db.prepare(sql).run(...params.map(v));
  }

  // ---------- repositories ----------
  listRepositories(): Repository[] {
    return this.all('SELECT * FROM Repository ORDER BY id').map(r => ({
      id: r.id as number,
      url: r.url as string,
      enabled: bool(r.enabled),
    }));
  }
  addRepository(url: string) {
    this.run(
      'INSERT OR IGNORE INTO Repository (url, enabled) VALUES (?, 1)',
      url,
    );
  }
  removeRepository(id: number) {
    this.run('DELETE FROM Repository WHERE id = ?', id);
  }

  // ---------- categories ----------
  getCategories(): Category[] {
    return this.all(
      'SELECT * FROM Category WHERE id != 2 ORDER BY sort, id',
    ) as unknown as Category[];
  }
  /** Finds a category by name, creating it if needed. Returns its id. */
  ensureCategory(name: string, sort?: number | null): number {
    const existing = this.get('SELECT id FROM Category WHERE name = ?', name);
    if (existing) return existing.id as number;
    const max = this.get('SELECT COALESCE(MAX(sort), 0) AS m FROM Category');
    const res = this.run(
      'INSERT INTO Category (name, sort) VALUES (?, ?)',
      name,
      sort ?? (max!.m as number) + 1,
    );
    return Number(res.lastInsertRowid);
  }
  renameCategory(id: number, name: string) {
    if (id <= 2) throw new Error('Built-in categories cannot be renamed');
    this.run('UPDATE Category SET name = ? WHERE id = ?', name, id);
  }
  /** Moves a category one place up (-1) or down (1). */
  moveCategory(id: number, direction: -1 | 1) {
    const cats = this.getCategories();
    const i = cats.findIndex(c => c.id === id);
    const j = i + direction;
    if (i < 0 || j < 0 || j >= cats.length) return;
    [cats[i], cats[j]] = [cats[j], cats[i]];
    this.transaction(() =>
      cats.forEach((c, k) =>
        this.run('UPDATE Category SET sort = ? WHERE id = ?', k + 1, c.id),
      ),
    );
  }
  deleteCategory(id: number) {
    if (id <= 2) throw new Error('Built-in categories cannot be deleted');
    this.run('DELETE FROM Category WHERE id = ?', id);
  }
  setNovelCategories(novelId: number, categoryIds: number[]) {
    this.transaction(() => {
      this.run('DELETE FROM NovelCategory WHERE novelId = ?', novelId);
      const ids = categoryIds.length ? categoryIds : [DEFAULT_CATEGORY_ID];
      for (const c of ids) {
        this.run(
          'INSERT OR IGNORE INTO NovelCategory (novelId, categoryId) VALUES (?, ?)',
          novelId,
          c,
        );
      }
    });
  }
  addNovelToCategory(novelId: number, categoryId: number) {
    this.run(
      'INSERT OR IGNORE INTO NovelCategory (novelId, categoryId) VALUES (?, ?)',
      novelId,
      categoryId,
    );
  }
  getAllNovelCategories(): { novelId: number; categoryId: number }[] {
    return this.all('SELECT novelId, categoryId FROM NovelCategory') as never;
  }

  // ---------- novels ----------
  getLibrary(): LibraryNovel[] {
    const rows = this.all(`
      SELECT n.*,
        (SELECT COUNT(*) FROM Chapter c WHERE c.novelId = n.id) AS totalChapters,
        (SELECT COUNT(*) FROM Chapter c WHERE c.novelId = n.id AND c.unread = 1) AS chaptersUnread,
        (SELECT COUNT(*) FROM Chapter c WHERE c.novelId = n.id AND c.isDownloaded = 1) AS chaptersDownloaded,
        (SELECT GROUP_CONCAT(categoryId) FROM NovelCategory nc WHERE nc.novelId = n.id) AS categoryIds
      FROM Novel n WHERE n.inLibrary = 1
      ORDER BY n.name COLLATE NOCASE`);
    return rows.map(r => ({
      ...toNovel(r),
      totalChapters: r.totalChapters as number,
      chaptersUnread: r.chaptersUnread as number,
      chaptersDownloaded: r.chaptersDownloaded as number,
      categoryIds: r.categoryIds
        ? String(r.categoryIds).split(',').map(Number)
        : [DEFAULT_CATEGORY_ID],
    }));
  }
  getAllNovels(): Novel[] {
    return this.all('SELECT * FROM Novel').map(toNovel);
  }
  getNovel(id: number): Novel | null {
    const r = this.get('SELECT * FROM Novel WHERE id = ?', id);
    return r ? toNovel(r) : null;
  }
  findNovel(pluginId: string, path: string): Novel | null {
    const r = this.get(
      'SELECT * FROM Novel WHERE pluginId = ? AND path = ?',
      pluginId,
      path,
    );
    return r ? toNovel(r) : null;
  }
  /** Insert or update by (pluginId, path); keys that are undefined are left alone. */
  upsertNovel(n: NovelUpsert): number {
    const cols = [
      'path',
      'pluginId',
      'name',
      'cover',
      'summary',
      'author',
      'artist',
      'status',
      'genres',
      'totalPages',
      'inLibrary',
    ] as const;
    const present = cols.filter(c => n[c] !== undefined);
    const updates = present
      .filter(c => c !== 'path' && c !== 'pluginId')
      .map(c => `"${c}" = excluded."${c}"`)
      .join(', ');
    this.run(
      `INSERT INTO Novel (${present
        .map(c => `"${c}"`)
        .join(', ')}) VALUES (${present.map(() => '?').join(', ')})
       ON CONFLICT(path, pluginId) DO UPDATE SET ${updates}`,
      ...present.map(c => n[c]),
    );
    return this.findNovel(n.pluginId, n.path)!.id;
  }
  setInLibrary(id: number, inLibrary: boolean) {
    this.run('UPDATE Novel SET inLibrary = ? WHERE id = ?', inLibrary, id);
    if (inLibrary) {
      const has = this.get('SELECT 1 FROM NovelCategory WHERE novelId = ?', id);
      if (!has) this.addNovelToCategory(id, DEFAULT_CATEGORY_ID);
    }
  }

  // ---------- chapters ----------
  getChapters(novelId: number): Chapter[] {
    return this.all(
      'SELECT * FROM Chapter WHERE novelId = ? ORDER BY CAST(page AS INTEGER), position, id',
      novelId,
    ).map(toChapter);
  }
  getChapter(id: number): Chapter | null {
    const r = this.get('SELECT * FROM Chapter WHERE id = ?', id);
    return r ? toChapter(r) : null;
  }
  getAdjacentChapterIds(chapter: Chapter): {
    prevId: number | null;
    nextId: number | null;
  } {
    const ids = this.all(
      'SELECT id FROM Chapter WHERE novelId = ? ORDER BY CAST(page AS INTEGER), position, id',
      chapter.novelId,
    ).map(r => r.id as number);
    const i = ids.indexOf(chapter.id);
    return {
      prevId: i > 0 ? ids[i - 1] : null,
      nextId: i >= 0 && i < ids.length - 1 ? ids[i + 1] : null,
    };
  }

  /**
   * Merges a chapter list into a novel. Source metadata (name, order...) is
   * updated; reading state is merged so that nothing already read becomes
   * unread again and progress only moves forward.
   */
  mergeChapters(novelId: number, chapters: ChapterUpsert[]): number {
    let added = 0;
    const find = this.db.prepare(
      'SELECT * FROM Chapter WHERE novelId = ? AND path = ?',
    );
    for (const [i, c] of chapters.entries()) {
      const existing = find.get(novelId, c.path) as Row | undefined;
      const position = c.position ?? i;
      if (!existing) {
        this.run(
          `INSERT INTO Chapter (novelId, path, name, releaseTime, chapterNumber, page, position, scanlator,
             bookmark, unread, readTime, progress, timeSpent, updatedTime)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          novelId,
          c.path,
          c.name,
          c.releaseTime ?? null,
          c.chapterNumber ?? null,
          c.page ?? '1',
          position,
          Array.isArray(c.scanlator)
            ? c.scanlator.join(', ')
            : c.scanlator ?? null,
          c.bookmark ?? false,
          c.unread ?? true,
          c.readTime ?? null,
          c.progress ?? null,
          c.timeSpent ?? 0,
          c.updatedTime ?? null,
        );
        added++;
        continue;
      }
      const old = toChapter(existing);
      const unread =
        c.unread === undefined || c.unread === null
          ? old.unread
          : old.unread && c.unread;
      const readTime =
        [old.readTime, c.readTime ?? null].filter(Boolean).sort().pop() ?? null;
      const progress = Math.max(old.progress ?? 0, c.progress ?? 0) || null;
      this.run(
        `UPDATE Chapter SET name = ?, releaseTime = COALESCE(?, releaseTime), chapterNumber = COALESCE(?, chapterNumber),
           page = ?, position = ?, scanlator = COALESCE(?, scanlator),
           bookmark = ?, unread = ?, readTime = ?, progress = ?, timeSpent = ?
         WHERE id = ?`,
        c.name,
        c.releaseTime ?? null,
        c.chapterNumber ?? null,
        c.page ?? old.page,
        position,
        Array.isArray(c.scanlator)
          ? c.scanlator.join(', ')
          : c.scanlator ?? null,
        old.bookmark || !!c.bookmark,
        unread,
        readTime,
        progress,
        Math.max(old.timeSpent, c.timeSpent ?? 0),
        old.id,
      );
    }
    return added;
  }

  markChapters(ids: number[], read: boolean) {
    const now = new Date().toISOString();
    this.transaction(() => {
      for (const id of ids) {
        if (read)
          this.run(
            'UPDATE Chapter SET unread = 0, progress = 100, readTime = COALESCE(readTime, ?) WHERE id = ?',
            now,
            id,
          );
        else
          this.run(
            'UPDATE Chapter SET unread = 1, progress = 0 WHERE id = ?',
            id,
          );
      }
    });
    this.touchNovelsOf(ids);
  }
  toggleBookmark(id: number) {
    this.run(
      'UPDATE Chapter SET bookmark = 1 - COALESCE(bookmark, 0) WHERE id = ?',
      id,
    );
  }
  setDownloaded(id: number, downloaded: boolean) {
    this.run(
      'UPDATE Chapter SET isDownloaded = ? WHERE id = ?',
      downloaded,
      id,
    );
  }
  /** Called when a chapter is opened and as the reader scrolls. */
  saveProgress(id: number, progress: number, markReadAt = 97) {
    const now = new Date().toISOString();
    const p = Math.max(0, Math.min(100, Math.round(progress)));
    this.run(
      `UPDATE Chapter SET progress = MAX(COALESCE(progress, 0), ?), readTime = ?,
         unread = CASE WHEN ? >= ? THEN 0 ELSE unread END
       WHERE id = ?`,
      p,
      now,
      p,
      markReadAt,
      id,
    );
    this.touchNovelsOf([id]);
  }
  private touchNovelsOf(chapterIds: number[]) {
    for (const id of chapterIds) {
      this.run(
        `UPDATE Novel SET lastReadAt = (SELECT MAX(readTime) FROM Chapter WHERE novelId = Novel.id)
         WHERE id = (SELECT novelId FROM Chapter WHERE id = ?)`,
        id,
      );
    }
  }

  // ---------- updates ----------
  getUpdates(limit = 500): UpdateEntry[] {
    return this.all(
      `SELECT c.id AS chapterId, c.name AS chapterName, c.updatedTime, c.unread, c.isDownloaded, c.bookmark,
              n.id AS novelId, n.name AS novelName, n.pluginId, n.path, n.cover
       FROM Chapter c JOIN Novel n ON n.id = c.novelId
       WHERE c.updatedTime IS NOT NULL AND n.inLibrary = 1
       ORDER BY c.updatedTime DESC, c.id DESC LIMIT ?`,
      limit,
    ).map(r => ({
      ...(r as unknown as UpdateEntry),
      unread: bool(r.unread),
      isDownloaded: bool(r.isDownloaded),
      bookmark: bool(r.bookmark),
    }));
  }
  clearUpdates() {
    this.run('UPDATE Chapter SET updatedTime = NULL');
  }
  chapterIdsUpdatedAt(novelId: number, time: string): number[] {
    return this.all(
      'SELECT id FROM Chapter WHERE novelId = ? AND updatedTime = ?',
      novelId,
      time,
    ).map(r => r.id as number);
  }
  setNovelUpdated(novelId: number, time: string) {
    this.run('UPDATE Novel SET lastUpdatedAt = ? WHERE id = ?', time, novelId);
  }

  // ---------- downloads ----------
  getDownloads(): DownloadGroup[] {
    return this.all(
      `SELECT n.id AS novelId, n.name AS novelName, n.pluginId, n.path, n.cover,
              COUNT(*) AS chapters, SUM(CASE WHEN c.unread = 0 THEN 1 ELSE 0 END) AS read
       FROM Chapter c JOIN Novel n ON n.id = c.novelId
       WHERE c.isDownloaded = 1
       GROUP BY n.id ORDER BY n.name COLLATE NOCASE`,
    ) as unknown as DownloadGroup[];
  }
  downloadedChapterIds(novelId?: number, readOnly = false): number[] {
    return this.all(
      `SELECT id FROM Chapter WHERE isDownloaded = 1
         ${novelId !== undefined ? 'AND novelId = ?' : ''}
         ${readOnly ? 'AND unread = 0' : ''}`,
      ...(novelId !== undefined ? [novelId] : []),
    ).map(r => r.id as number);
  }

  // ---------- statistics ----------
  getStats(): Stats {
    const one = (sql: string) => (this.get(sql)?.n as number) ?? 0;
    const lib = 'SELECT id FROM Novel WHERE inLibrary = 1';
    const genres = new Map<string, number>();
    for (const r of this.all(
      'SELECT genres FROM Novel WHERE inLibrary = 1 AND genres IS NOT NULL',
    )) {
      for (const g of String(r.genres).split(/\s*,\s*/)) {
        if (g) genres.set(g, (genres.get(g) ?? 0) + 1);
      }
    }
    return {
      novels: one('SELECT COUNT(*) AS n FROM Novel WHERE inLibrary = 1'),
      chaptersTotal: one(
        `SELECT COUNT(*) AS n FROM Chapter WHERE novelId IN (${lib})`,
      ),
      chaptersRead: one(
        `SELECT COUNT(*) AS n FROM Chapter WHERE unread = 0 AND novelId IN (${lib})`,
      ),
      chaptersUnread: one(
        `SELECT COUNT(*) AS n FROM Chapter WHERE unread = 1 AND novelId IN (${lib})`,
      ),
      chaptersDownloaded: one(
        'SELECT COUNT(*) AS n FROM Chapter WHERE isDownloaded = 1',
      ),
      sources: one(
        'SELECT COUNT(DISTINCT pluginId) AS n FROM Novel WHERE inLibrary = 1',
      ),
      timeSpent: one('SELECT COALESCE(SUM(timeSpent), 0) AS n FROM Chapter'),
      reading: this.readingSummary(),
      statuses: this.all(
        `SELECT COALESCE(status, 'Unknown') AS name, COUNT(*) AS count FROM Novel
         WHERE inLibrary = 1 GROUP BY 1 ORDER BY 2 DESC`,
      ) as never,
      genres: [...genres]
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 12),
      bySource: this.all(
        `SELECT pluginId AS name, COUNT(*) AS count FROM Novel
         WHERE inLibrary = 1 GROUP BY 1 ORDER BY 2 DESC`,
      ) as never,
    };
  }
  /** Daily reading time from ReadingDay, as the phone's stats show it. */
  readingSummary(now = new Date()): ReadingSummary {
    const dayOf = (back: number) =>
      localDayKey(
        new Date(now.getFullYear(), now.getMonth(), now.getDate() - back),
      );
    const days = Array.from({ length: 30 }, (_, i) => ({
      day: dayOf(29 - i),
      ms: 0,
    }));
    const byDay = new Map(
      this.all(
        'SELECT day, SUM(ms) AS ms FROM ReadingDay WHERE day >= ? GROUP BY day',
        days[0].day,
      ).map(r => [r.day as string, Number(r.ms)]),
    );
    for (const d of days) d.ms = byDay.get(d.day) ?? 0;
    const active = this.all(
      'SELECT day FROM ReadingDay GROUP BY day HAVING SUM(ms) >= ? ORDER BY day',
      STREAK_MIN_MS,
    ).map(r => r.day as string);
    const set = new Set(active);
    // The streak survives until today ends: count back from yesterday if
    // nothing was read yet today.
    let back = set.has(dayOf(0)) ? 0 : 1;
    let streak = 0;
    while (set.has(dayOf(back))) {
      streak++;
      back++;
    }
    let bestStreak = 0;
    let run = 0;
    let prev: number | null = null;
    for (const day of active) {
      const [y, m, d] = day.split('-').map(Number);
      const t = new Date(y, m - 1, d).getTime();
      run =
        prev !== null && Math.round((t - prev) / 86400000) === 1 ? run + 1 : 1;
      bestStreak = Math.max(bestStreak, run);
      prev = t;
    }
    const sum = (list: typeof days) => list.reduce((a, d) => a + d.ms, 0);
    return {
      todayMs: days[29].ms,
      last7Ms: sum(days.slice(-7)),
      last30Ms: sum(days),
      days,
      streak,
      bestStreak,
      since:
        (this.get('SELECT MIN(day) AS day FROM ReadingDay')?.day as string) ??
        null,
    };
  }

  /** Chapter.timeSpent is in seconds here (the phone uses ms). */
  addReadingTime(chapterId: number, seconds: number) {
    this.run(
      'UPDATE Chapter SET timeSpent = COALESCE(timeSpent, 0) + ? WHERE id = ?',
      Math.round(seconds),
      chapterId,
    );
    this.run(
      `INSERT INTO ReadingDay (day, novelId, ms)
       SELECT date('now', 'localtime'), novelId, ? FROM Chapter WHERE id = ?
       ON CONFLICT (day, novelId) DO UPDATE SET ms = ms + excluded.ms`,
      Math.round(seconds * 1000),
      chapterId,
    );
  }

  // ---------- maintenance ----------
  /** Deletes novels that aren't in the library; returns them for file cleanup. */
  deleteNonLibraryNovels(): { id: number; pluginId: string }[] {
    const rows = this.all(
      'SELECT id, pluginId FROM Novel WHERE inLibrary = 0',
    ) as unknown as { id: number; pluginId: string }[];
    this.run('DELETE FROM Novel WHERE inLibrary = 0');
    return rows;
  }
  reindex() {
    this.db.exec('REINDEX');
    this.db.exec('ANALYZE');
  }

  getHistory(limit = 100): HistoryEntry[] {
    return this.all(
      `SELECT c.id AS chapterId, c.name AS chapterName, c.readTime, c.progress,
              n.id AS novelId, n.name AS novelName, n.pluginId, n.cover
       FROM Chapter c JOIN Novel n ON n.id = c.novelId
       WHERE c.readTime IS NOT NULL
         AND c.readTime = (SELECT MAX(readTime) FROM Chapter c2 WHERE c2.novelId = c.novelId)
       ORDER BY c.readTime DESC LIMIT ?`,
      limit,
    ) as unknown as HistoryEntry[];
  }

  // ---------- sync support ----------
  /** The underlying connection, for the sync store's own tables. */
  get raw(): DatabaseSync {
    return this.db;
  }

  /** Finds a novel, creating a bare row (no chapters yet) if missing. */
  findOrCreateNovel(
    pluginId: string,
    path: string,
    name: string,
    cover?: string | null,
  ): Novel {
    const existing = this.findNovel(pluginId, path);
    if (existing) return existing;
    this.upsertNovel({
      pluginId,
      path,
      name,
      cover: cover ?? null,
      inLibrary: false,
    });
    return this.findNovel(pluginId, path)!;
  }

  findOrCreateChapter(
    novelId: number,
    path: string,
    name: string,
    page?: string | null,
    position?: number | null,
  ): Chapter {
    const r = this.get(
      'SELECT * FROM Chapter WHERE novelId = ? AND path = ?',
      novelId,
      path,
    );
    if (r) return toChapter(r);
    const res = this.run(
      'INSERT INTO Chapter (novelId, path, name, page, position) VALUES (?, ?, ?, ?, ?)',
      novelId,
      path,
      name,
      page ?? '1',
      position ?? 0,
    );
    return this.getChapter(Number(res.lastInsertRowid))!;
  }

  /** Sets synced chapter fields exactly as given (no max/merge logic). */
  setChapterFields(
    id: number,
    f: {
      unread?: boolean;
      progress?: number | null;
      bookmark?: boolean;
      readTime?: string | null;
    },
  ) {
    const cols = (
      ['unread', 'progress', 'bookmark', 'readTime'] as const
    ).filter(k => f[k] !== undefined);
    if (!cols.length) return;
    this.run(
      `UPDATE Chapter SET ${cols
        .map(c => `"${c}" = ?`)
        .join(', ')} WHERE id = ?`,
      ...cols.map(c => f[c]),
      id,
    );
    this.touchNovelsOf([id]);
  }

  setInLibraryRaw(id: number, inLibrary: boolean) {
    this.run('UPDATE Novel SET inLibrary = ? WHERE id = ?', inLibrary, id);
  }

  getNovelCategoryNames(novelId: number): string[] {
    return this.all(
      'SELECT c.name FROM NovelCategory nc JOIN Category c ON c.id = nc.categoryId WHERE nc.novelId = ? ORDER BY c.sort, c.id',
      novelId,
    ).map(r => r.name as string);
  }

  setNovelCategoryNames(novelId: number, names: string[]) {
    const ids = names.map(n =>
      n === 'Default' ? DEFAULT_CATEGORY_ID : this.ensureCategory(n),
    );
    this.setNovelCategories(novelId, ids);
  }

  /** Chapters whose state differs from "never opened", for the first sync. */
  getChaptersWithState(novelId: number): Chapter[] {
    return this.all(
      `SELECT * FROM Chapter WHERE novelId = ?
         AND (unread = 0 OR COALESCE(progress, 0) > 0 OR bookmark = 1 OR readTime IS NOT NULL)`,
      novelId,
    ).map(toChapter);
  }

  /** Raw rows for backup export, in LNReader's backup shape. */
  getNovelRowsForBackup(): Row[] {
    return this.all('SELECT * FROM Novel WHERE inLibrary = 1');
  }
  getChapterRowsForBackup(novelId: number): Row[] {
    return this.all(
      'SELECT * FROM Chapter WHERE novelId = ? ORDER BY CAST(page AS INTEGER), position, id',
      novelId,
    );
  }
}
