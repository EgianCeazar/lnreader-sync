// Connects the shared SyncEngine to the desktop database.
import type { SQLInputValue } from 'node:sqlite';
import {
  historicTimestamp,
  mergeRecords,
  newDeviceId,
  recordKey,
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
`;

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
  }
}

export type ChapterField = keyof ChapterFields;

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

  async enable() {
    if (!this.enabled) {
      this.store.setMeta('enabled', '1');
      await this.seed();
    }
  }

  disable() {
    this.store.setMeta('enabled', null);
  }

  async sync(transport: SyncTransport, quick = false): Promise<SyncResult> {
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
