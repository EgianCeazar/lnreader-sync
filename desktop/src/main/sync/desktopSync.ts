// Connects the shared SyncEngine to the desktop database.
import type { SQLInputValue } from 'node:sqlite';
import {
  historicTimestamp,
  mergeRecords,
  dayField,
  newDeviceId,
  parseTimeField,
  recordKey,
  timeField,
  SyncEngine,
  type ChapterFields,
  type ChapterRecord,
  type ItemKind,
  type ItemRecord,
  type NovelFields,
  type NovelRecord,
  type SyncRecord,
  type SyncResult,
  type SyncStore,
  type SyncTransport,
} from '../../sync/engine';
import type { Db } from '../db';

const SYNC_SCHEMA = `
CREATE TABLE IF NOT EXISTS SyncMeta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS SyncCursor (device TEXT PRIMARY KEY, seq INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS SyncClock (key TEXT NOT NULL, field TEXT NOT NULL, ts TEXT NOT NULL, PRIMARY KEY (key, field));
CREATE TABLE IF NOT EXISTS SyncOutbox (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL UNIQUE, record TEXT NOT NULL);
-- Other devices' shares of reading time (ms), already added into
-- Chapter.timeSpent (seconds) / ReadingDay.ms. Own time = total minus these.
CREATE TABLE IF NOT EXISTS SyncRemoteTime (chapterId INTEGER NOT NULL, device TEXT NOT NULL, ms INTEGER NOT NULL, PRIMARY KEY (chapterId, device));
CREATE TABLE IF NOT EXISTS SyncRemoteDay (day TEXT NOT NULL, novelId INTEGER NOT NULL, device TEXT NOT NULL, ms INTEGER NOT NULL, PRIMARY KEY (day, novelId, device));
`;

/** Local calendar day, YYYY-MM-DD (as ReadingDay stores it). */
const localDay = (ms: number) => {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

/** How sync reads and changes installed extensions and repositories. */
export interface ItemAdapter {
  list(kind: ItemKind): Promise<Record<string, Record<string, unknown>>>;
  apply(record: ItemRecord, present: boolean): Promise<void>;
}

class DesktopStore implements SyncStore {
  constructor(private db: Db, private items?: ItemAdapter) {
    db.raw.exec(SYNC_SCHEMA);
  }
  async listItems(kind: ItemKind) {
    return this.items ? this.items.list(kind) : {};
  }
  async applyItem(record: ItemRecord, present: boolean) {
    await this.items?.apply(record, present);
  }
  private q(sql: string) {
    return this.db.raw.prepare(sql);
  }
  getMeta(key: string): string | null {
    const r = this.q('SELECT value FROM SyncMeta WHERE key = ?').get(key) as
      | { value: string }
      | undefined;
    return r?.value ?? null;
  }
  setMeta(key: string, value: string | null) {
    if (value === null) this.q('DELETE FROM SyncMeta WHERE key = ?').run(key);
    else
      this.q('INSERT OR REPLACE INTO SyncMeta (key, value) VALUES (?, ?)').run(
        key,
        value,
      );
  }

  async getDeviceId() {
    let id = this.getMeta('deviceId');
    if (!id) {
      id = 'pc' + newDeviceId();
      this.setMeta('deviceId', id);
    }
    return id;
  }
  async getOwnSeq() {
    return Number(this.getMeta('ownSeq') ?? 0);
  }
  async setOwnSeq(seq: number) {
    this.setMeta('ownSeq', String(seq));
  }
  async getCursor(device: string) {
    const r = this.q('SELECT seq FROM SyncCursor WHERE device = ?').get(
      device,
    ) as { seq: number } | undefined;
    return r?.seq ?? 0;
  }
  async setCursor(device: string, seq: number) {
    this.q('INSERT OR REPLACE INTO SyncCursor (device, seq) VALUES (?, ?)').run(
      device,
      seq,
    );
  }
  async getClock(key: string, field: string) {
    const r = this.q(
      'SELECT ts FROM SyncClock WHERE key = ? AND field = ?',
    ).get(key, field) as { ts: string } | undefined;
    return r?.ts ?? null;
  }
  async setClock(key: string, field: string, ts: string) {
    this.q(
      'INSERT OR REPLACE INTO SyncClock (key, field, ts) VALUES (?, ?, ?)',
    ).run(key, field, ts);
  }
  async readOutbox() {
    return (
      this.q('SELECT id, record FROM SyncOutbox ORDER BY id').all() as {
        id: number;
        record: string;
      }[]
    ).map(r => ({
      id: r.id,
      record: JSON.parse(r.record) as SyncRecord,
    }));
  }
  async writeOutbox(record: SyncRecord) {
    const key = recordKey(record);
    const existing = this.q('SELECT record FROM SyncOutbox WHERE key = ?').get(
      key,
    ) as { record: string } | undefined;
    const merged = existing
      ? mergeRecords(JSON.parse(existing.record), record)
      : record;
    // Re-inserting moves the entry to the end; ids of other entries are stable.
    this.q('DELETE FROM SyncOutbox WHERE key = ?').run(key);
    this.q('INSERT INTO SyncOutbox (key, record) VALUES (?, ?)').run(
      key,
      JSON.stringify(merged),
    );
  }
  async deleteOutbox(ids: number[]) {
    const del = this.q('DELETE FROM SyncOutbox WHERE id = ?');
    for (const id of ids) del.run(id as SQLInputValue);
  }
  outboxSize(): number {
    return (
      this.q('SELECT COUNT(*) AS n FROM SyncOutbox').get() as { n: number }
    ).n;
  }

  async applyNovel(rec: NovelRecord, f: NovelFields) {
    const novel = this.db.findOrCreateNovel(
      rec.pluginId,
      rec.novelPath,
      rec.m.name,
      rec.m.cover,
    );
    await this.applyDays(novel.id, f);
    if (f.inLibrary !== undefined)
      this.db.setInLibraryRaw(novel.id, f.inLibrary);
    if (f.categories !== undefined)
      this.db.setNovelCategoryNames(novel.id, f.categories);
  }
  async applyChapter(rec: ChapterRecord, f: ChapterFields) {
    const novel = this.db.findOrCreateNovel(
      rec.pluginId,
      rec.novelPath,
      rec.m.novelName,
    );
    const ch = this.db.findOrCreateChapter(
      novel.id,
      rec.chapterPath,
      rec.m.name,
      rec.m.page,
      rec.m.position,
    );
    this.db.setChapterFields(ch.id, {
      unread: f.unread,
      progress: f.progress,
      bookmark: f.bookmark,
      readTime: f.readTime,
    });
    await this.applyTime(ch.id, f);
  }

  private remoteChapterMs(chapterId: number): number {
    return (
      this.q(
        'SELECT COALESCE(SUM(ms), 0) AS ms FROM SyncRemoteTime WHERE chapterId = ?',
      ).get(chapterId) as { ms: number }
    ).ms;
  }

  /** Other devices' chapter time, added into Chapter.timeSpent (seconds). */
  private async applyTime(chapterId: number, f: ChapterFields) {
    const me = await this.getDeviceId();
    for (const [field, value] of Object.entries(f)) {
      const parsed = parseTimeField(field);
      if (parsed?.kind !== 'time' || parsed.device === me) continue;
      const ms = Math.max(0, Math.round(Number(value) || 0));
      const before = this.remoteChapterMs(chapterId);
      this.q(
        'INSERT OR REPLACE INTO SyncRemoteTime (chapterId, device, ms) VALUES (?, ?, ?)',
      ).run(chapterId, parsed.device, ms);
      const after = this.remoteChapterMs(chapterId);
      // Whole seconds of the others' total, so rounding never adds up.
      const delta = Math.round(after / 1000) - Math.round(before / 1000);
      if (delta) {
        this.q(
          'UPDATE Chapter SET timeSpent = MAX(0, COALESCE(timeSpent, 0) + ?) WHERE id = ?',
        ).run(delta, chapterId);
      }
    }
  }

  /** Other devices' daily time for a novel, added into ReadingDay. */
  private async applyDays(novelId: number, f: NovelFields) {
    const me = await this.getDeviceId();
    for (const [field, value] of Object.entries(f)) {
      const parsed = parseTimeField(field);
      if (parsed?.kind !== 'day' || parsed.device === me) continue;
      const ms = Math.max(0, Math.round(Number(value) || 0));
      const old =
        (
          this.q(
            'SELECT ms FROM SyncRemoteDay WHERE day = ? AND novelId = ? AND device = ?',
          ).get(parsed.day!, novelId, parsed.device) as
            | { ms: number }
            | undefined
        )?.ms ?? 0;
      if (ms === old) continue;
      this.q(
        'INSERT OR REPLACE INTO SyncRemoteDay (day, novelId, device, ms) VALUES (?, ?, ?, ?)',
      ).run(parsed.day!, novelId, parsed.device, ms);
      // Two steps: an upsert's excluded value can't carry a decrease.

      this.q(
        'INSERT OR IGNORE INTO ReadingDay (day, novelId, ms) VALUES (?, ?, 0)',
      ).run(parsed.day!, novelId);

      this.q(
        'UPDATE ReadingDay SET ms = MAX(0, ms + ?) WHERE day = ? AND novelId = ?',
      ).run(ms - old, parsed.day!, novelId);
    }
  }

  /** This device's own reading time for a chapter, in ms. */
  ownChapterMs(chapterId: number): number {
    const r = this.q('SELECT timeSpent FROM Chapter WHERE id = ?').get(
      chapterId,
    ) as { timeSpent: number | null } | undefined;
    const remoteSec = Math.round(this.remoteChapterMs(chapterId) / 1000);
    return Math.max(0, ((r?.timeSpent ?? 0) - remoteSec) * 1000);
  }

  /** This device's own daily times for a novel, from a day on. */
  async ownDays(novelId: number, fromDay = '0000-00-00') {
    const me = await this.getDeviceId();
    const days = this.q(
      `SELECT d.day, d.ms - COALESCE((SELECT SUM(ms) FROM SyncRemoteDay r
         WHERE r.day = d.day AND r.novelId = d.novelId), 0) AS ms
       FROM ReadingDay d WHERE d.novelId = ? AND d.day >= ?`,
    ).all(novelId, fromDay) as { day: string; ms: number }[];
    const values: NovelFields = {};
    for (const d of days) if (d.ms > 0) values[dayField(me, d.day)] = d.ms;
    return values;
  }

  /** Forgets what other devices' files said, so the next sync re-reads them. */
  rereadOthers() {
    this.db.raw.exec(
      "DELETE FROM SyncCursor; DELETE FROM SyncClock WHERE field LIKE 'time:%' OR field LIKE 'day:%';",
    );
  }

  chaptersWithTime() {
    return this.q(
      'SELECT id FROM Chapter WHERE COALESCE(timeSpent, 0) > 0',
    ).all() as { id: number }[];
  }

  novelsWithDays() {
    return this.q('SELECT DISTINCT novelId AS id FROM ReadingDay').all() as {
      id: number;
    }[];
  }
}

export type ChapterField = 'unread' | 'progress' | 'bookmark' | 'readTime';

/** Desktop-facing sync API: record changes, seed, and run syncs. */
export class DesktopSync {
  readonly store: DesktopStore;
  readonly engine: SyncEngine;

  constructor(private db: Db, deviceName: string, items?: ItemAdapter) {
    this.store = new DesktopStore(db, items);
    this.engine = new SyncEngine(this.store, deviceName);
  }

  get enabled() {
    return this.store.getMeta('enabled') === '1';
  }

  /** Records the current state of the given fields of some chapters. */
  async recordChapters(ids: number[], fields: ChapterField[]) {
    if (!this.enabled) return;
    for (const id of ids) {
      const ch = this.db.getChapter(id);
      if (!ch) continue;
      const novel = this.db.getNovel(ch.novelId)!;
      const values: ChapterFields = {};
      for (const f of fields) (values as Record<string, unknown>)[f] = ch[f];
      await this.engine.recordChapter(
        {
          pluginId: novel.pluginId,
          novelPath: novel.path,
          chapterPath: ch.path,
        },
        {
          novelName: novel.name,
          name: ch.name,
          page: ch.page,
          position: ch.position,
        },
        values,
      );
    }
  }

  async recordNovel(id: number, fields: (keyof NovelFields)[]) {
    if (!this.enabled) return;
    const novel = this.db.getNovel(id);
    if (!novel) return;
    const values: NovelFields = {};
    if (fields.includes('inLibrary')) values.inLibrary = novel.inLibrary;
    if (fields.includes('categories'))
      values.categories = this.db.getNovelCategoryNames(id);
    await this.engine.recordNovel(
      { pluginId: novel.pluginId, novelPath: novel.path },
      { name: novel.name, cover: novel.cover },
      values,
    );
  }

  /**
   * Queues the whole library once, with timestamps taken from the data
   * itself (see historicTimestamp), so stale states never win.
   */
  async seed() {
    const me = await this.store.getDeviceId();
    for (const novel of this.db.getAllNovels()) {
      if (!novel.inLibrary) continue;
      const id = { pluginId: novel.pluginId, novelPath: novel.path };
      const ts = historicTimestamp(novel.lastReadAt, me);
      await this.engine.recordNovel(
        id,
        { name: novel.name, cover: novel.cover },
        {
          inLibrary: true,
          categories: this.db.getNovelCategoryNames(novel.id),
        },
        ts,
      );
      for (const ch of this.db.getChaptersWithState(novel.id)) {
        await this.engine.recordChapter(
          { ...id, chapterPath: ch.path },
          {
            novelName: novel.name,
            name: ch.name,
            page: ch.page,
            position: ch.position,
          },
          {
            unread: ch.unread,
            progress: ch.progress,
            bookmark: ch.bookmark,
            readTime: ch.readTime,
          },
          historicTimestamp(ch.readTime, me),
        );
      }
    }
  }

  /**
   * Records this device's reading time for a chapter and its novel's
   * recent days (today, and yesterday for reading across midnight).
   */
  async recordTime(chapterId: number) {
    if (!this.enabled) return;
    const ch = this.db.getChapter(chapterId);
    if (!ch) return;
    const novel = this.db.getNovel(ch.novelId)!;
    const me = await this.store.getDeviceId();
    const id = { pluginId: novel.pluginId, novelPath: novel.path };
    await this.engine.recordChapter(
      { ...id, chapterPath: ch.path },
      {
        novelName: novel.name,
        name: ch.name,
        page: ch.page,
        position: ch.position,
      },
      { [timeField(me)]: this.store.ownChapterMs(chapterId) },
    );
    const days = await this.store.ownDays(
      novel.id,
      localDay(Date.now() - 86400000),
    );
    if (Object.keys(days).length) {
      await this.engine.recordNovel(
        id,
        { name: novel.name, cover: novel.cover },
        days,
      );
    }
  }

  /**
   * Queues all of this device's reading time. Runs when sync is turned on,
   * and once after the update that added time sync; then it also re-reads
   * the other devices' files, as an older version may have skipped their
   * time fields.
   */
  async seedTime(rereadOthers = false) {
    if (rereadOthers) this.store.rereadOthers();
    const me = await this.store.getDeviceId();
    for (const { id: chapterId } of this.store.chaptersWithTime()) {
      const ms = this.store.ownChapterMs(chapterId);
      const ch = this.db.getChapter(chapterId);
      if (!ch || ms <= 0) continue;
      const novel = this.db.getNovel(ch.novelId)!;
      await this.engine.recordChapter(
        {
          pluginId: novel.pluginId,
          novelPath: novel.path,
          chapterPath: ch.path,
        },
        {
          novelName: novel.name,
          name: ch.name,
          page: ch.page,
          position: ch.position,
        },
        { [timeField(me)]: ms },
      );
    }
    for (const { id: novelId } of this.store.novelsWithDays()) {
      const novel = this.db.getNovel(novelId);
      const days = await this.store.ownDays(novelId);
      if (!novel || !Object.keys(days).length) continue;
      await this.engine.recordNovel(
        { pluginId: novel.pluginId, novelPath: novel.path },
        { name: novel.name, cover: novel.cover },
        days,
      );
    }
    this.store.setMeta('timeSync', '1');
  }

  async enable() {
    if (!this.enabled) {
      this.store.setMeta('enabled', '1');
      await this.seed();
      await this.seedTime();
    }
  }

  disable() {
    this.store.setMeta('enabled', null);
  }

  async sync(transport: SyncTransport, quick = false): Promise<SyncResult> {
    // First sync after the update that added reading time to sync.
    if (this.store.getMeta('timeSync') !== '1') await this.seedTime(true);
    const result = quick
      ? await this.engine.quickSync(transport)
      : await this.engine.sync(transport);
    this.store.setMeta('lastSync', new Date().toISOString());
    return result;
  }

  status() {
    return {
      enabled: this.enabled,
      lastSync: this.store.getMeta('lastSync'),
      pending: this.store.outboxSize(),
    };
  }
}
