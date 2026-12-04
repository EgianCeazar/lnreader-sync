// Sync tables and change-capture triggers.
//
// Instead of hooking every query that changes reading state, triggers log
// each changed row into SyncDirty. The sync service later reads the current
// values of those rows and hands them to the engine. While remote changes
// are being applied, SyncMeta.applying is set and the triggers stay quiet.

type SqlExecutor = { executeSync: (sql: string) => unknown };

/** Milliseconds since the epoch, in SQLite. */
const NOW_MS = "CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)";
const NOT_APPLYING =
  "(SELECT value FROM SyncMeta WHERE key = 'applying') IS NULL";

export const SYNC_SCHEMA = [
  'CREATE TABLE IF NOT EXISTS SyncMeta (key TEXT PRIMARY KEY, value TEXT)',
  'CREATE TABLE IF NOT EXISTS SyncCursor (device TEXT PRIMARY KEY, seq INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS SyncClock (key TEXT NOT NULL, field TEXT NOT NULL, ts TEXT NOT NULL, PRIMARY KEY (key, field))',
  'CREATE TABLE IF NOT EXISTS SyncOutbox (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL UNIQUE, record TEXT NOT NULL)',
  // Novels created by sync that still need a full fetch from their source.
  'CREATE TABLE IF NOT EXISTS SyncStub (novelId INTEGER PRIMARY KEY)',
  // Other devices' shares of reading time, already added into
  // Chapter.timeSpent / ReadingDay.ms. Own time = total minus these.
  'CREATE TABLE IF NOT EXISTS SyncRemoteTime (chapterId INTEGER NOT NULL, device TEXT NOT NULL, ms INTEGER NOT NULL, PRIMARY KEY (chapterId, device))',
  'CREATE TABLE IF NOT EXISTS SyncRemoteDay (day TEXT NOT NULL, novelId INTEGER NOT NULL, device TEXT NOT NULL, ms INTEGER NOT NULL, PRIMARY KEY (day, novelId, device))',
  // kind: 'c' = chapter (rowId = Chapter.id), 'n' = novel (rowId = Novel.id)
  `CREATE TABLE IF NOT EXISTS SyncDirty (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     kind TEXT NOT NULL,
     rowId INTEGER NOT NULL,
     fields TEXT NOT NULL,
     ms INTEGER NOT NULL
   )`,
];

const trigger = (
  name: string,
  on: string,
  when: string,
  kind: string,
  rowId: string,
  fields: string,
) => `
CREATE TRIGGER IF NOT EXISTS ${name} ${on}
WHEN ${NOT_APPLYING} ${when ? 'AND ' + when : ''}
  AND (SELECT value FROM SyncMeta WHERE key = 'enabled') = '1'
BEGIN
  INSERT INTO SyncDirty (kind, rowId, fields, ms) VALUES ('${kind}', ${rowId}, '${fields}', ${NOW_MS});
END`;

export const SYNC_TRIGGERS: [string, string][] = [
  [
    'sync_chapter_read',
    trigger(
      'sync_chapter_read',
      'AFTER UPDATE OF unread ON Chapter',
      'OLD.unread IS NOT NEW.unread',
      'c',
      'NEW.id',
      'unread',
    ),
  ],
  [
    'sync_chapter_progress',
    trigger(
      'sync_chapter_progress',
      'AFTER UPDATE OF progress ON Chapter',
      'OLD.progress IS NOT NEW.progress',
      'c',
      'NEW.id',
      'progress',
    ),
  ],
  [
    'sync_chapter_bookmark',
    trigger(
      'sync_chapter_bookmark',
      'AFTER UPDATE OF bookmark ON Chapter',
      'OLD.bookmark IS NOT NEW.bookmark',
      'c',
      'NEW.id',
      'bookmark',
    ),
  ],
  [
    'sync_chapter_readtime',
    trigger(
      'sync_chapter_readtime',
      'AFTER UPDATE OF readTime ON Chapter',
      'OLD.readTime IS NOT NEW.readTime',
      'c',
      'NEW.id',
      'readTime',
    ),
  ],
  [
    'sync_chapter_time',
    trigger(
      'sync_chapter_time',
      'AFTER UPDATE OF timeSpent ON Chapter',
      'OLD.timeSpent IS NOT NEW.timeSpent',
      'c',
      'NEW.id',
      'time',
    ),
  ],
  [
    'sync_day_insert',
    trigger(
      'sync_day_insert',
      'AFTER INSERT ON ReadingDay',
      '',
      'n',
      'NEW.novelId',
      'days',
    ),
  ],
  [
    'sync_day_update',
    trigger(
      'sync_day_update',
      'AFTER UPDATE OF ms ON ReadingDay',
      'OLD.ms IS NOT NEW.ms',
      'n',
      'NEW.novelId',
      'days',
    ),
  ],
  // Chapters inserted with reading state (e.g. by a backup restore).
  [
    'sync_chapter_insert',
    trigger(
      'sync_chapter_insert',
      'AFTER INSERT ON Chapter',
      '(NEW.unread = 0 OR COALESCE(NEW.progress, 0) > 0 OR NEW.bookmark = 1)',
      'c',
      'NEW.id',
      'unread,progress,bookmark,readTime',
    ),
  ],
  [
    'sync_novel_library',
    trigger(
      'sync_novel_library',
      'AFTER UPDATE OF inLibrary ON Novel',
      'OLD.inLibrary IS NOT NEW.inLibrary',
      'n',
      'NEW.id',
      'inLibrary,categories',
    ),
  ],
  [
    'sync_novel_category_add',
    trigger(
      'sync_novel_category_add',
      'AFTER INSERT ON NovelCategory',
      '',
      'n',
      'NEW.novelId',
      'categories',
    ),
  ],
  [
    'sync_novel_category_remove',
    trigger(
      'sync_novel_category_remove',
      'AFTER DELETE ON NovelCategory',
      '',
      'n',
      'OLD.novelId',
      'categories',
    ),
  ],
];

/** Called from runDatabaseBootstrap (src/database/db.ts). */
export const createSyncTables = (executor: SqlExecutor) => {
  SYNC_SCHEMA.forEach(q => executor.executeSync(q));
  // Recreate triggers so changes to their definition take effect.
  for (const [name, sql] of SYNC_TRIGGERS) {
    executor.executeSync(`DROP TRIGGER IF EXISTS ${name}`);
    executor.executeSync(sql);
  }
};
