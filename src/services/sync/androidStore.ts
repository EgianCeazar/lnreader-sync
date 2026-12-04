// SyncStore for the Android app (op-sqlite).
import { db, dbManager } from '@database/db';
import {
  createRepository,
  deleteRepositoryById,
  getRepositoriesFromDb,
} from '@database/queries/RepositoryQueries';
import {
  INSTALLED_PLUGINS_KEY,
  installPlugin,
  uninstallPlugin,
} from '@plugins/pluginManager';
import type { PluginItem } from '@plugins/types';
import { getMMKVObject, setMMKVObject } from '@utils/mmkv/mmkv';
import {
  historicTimestamp,
  mergeRecords,
  newDeviceId,
  parseTimeField,
  recordKey,
  timeField,
  dayField,
  type ChapterFields,
  type ChapterRecord,
  type ItemKind,
  type ItemRecord,
  type NovelFields,
  type NovelRecord,
  type SyncEngine,
  type SyncRecord,
  type SyncStore,
} from './engine';

type Row = Record<string, any>;

const DEFAULT_CATEGORY_ID = 1;
const LOCAL_CATEGORY_ID = 2;

const rows = async (sql: string, params: any[] = []): Promise<Row[]> =>
  ((await db.execute(sql, params)).rows ?? []) as Row[];
const first = async (sql: string, params: any[] = []) =>
  (await rows(sql, params))[0];
const write = (sql: string, params: any[] = []) =>
  dbManager.writeRaw(async tx => {
    await tx.execute(sql, params);
  });

// --- readTime: stored as local "YYYY-MM-DD HH:MM:SS", synced as ISO UTC ---
const p2 = (n: number) => String(n).padStart(2, '0');
export const localToIso = (v: string | null | undefined): string | null => {
  if (!v) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(v);
  if (!m) return null;
  if (/Z|[+-]\d{2}:?\d{2}$/.test(v)) return new Date(v).toISOString();
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).toISOString();
};
/** Local calendar day, YYYY-MM-DD (as ReadingDay stores it). */
const localDay = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
};

export const isoToLocal = (v: string | null | undefined): string | null => {
  if (!v) return null;
  const d = new Date(v);
  if (isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(
    d.getHours(),
  )}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
};

export class AndroidStore implements SyncStore {
  async getMeta(key: string): Promise<string | null> {
    return (
      (await first('SELECT value FROM SyncMeta WHERE key = ?', [key]))?.value ??
      null
    );
  }
  async setMeta(key: string, value: string | null) {
    if (value === null) {
      await write('DELETE FROM SyncMeta WHERE key = ?', [key]);
    } else {
      await write(
        'INSERT OR REPLACE INTO SyncMeta (key, value) VALUES (?, ?)',
        [key, value],
      );
    }
  }

  async getDeviceId() {
    let id = await this.getMeta('deviceId');
    if (!id) {
      id = 'an' + newDeviceId();
      await this.setMeta('deviceId', id);
    }
    return id;
  }
  async getOwnSeq() {
    return Number((await this.getMeta('ownSeq')) ?? 0);
  }
  async setOwnSeq(seq: number) {
    await this.setMeta('ownSeq', String(seq));
  }
  async getCursor(device: string) {
    return (
      (await first('SELECT seq FROM SyncCursor WHERE device = ?', [device]))
        ?.seq ?? 0
    );
  }
  async setCursor(device: string, seq: number) {
    await write(
      'INSERT OR REPLACE INTO SyncCursor (device, seq) VALUES (?, ?)',
      [device, seq],
    );
  }
  async getClock(key: string, field: string) {
    return (
      (
        await first('SELECT ts FROM SyncClock WHERE key = ? AND field = ?', [
          key,
          field,
        ])
      )?.ts ?? null
    );
  }
  async setClock(key: string, field: string, ts: string) {
    await write(
      'INSERT OR REPLACE INTO SyncClock (key, field, ts) VALUES (?, ?, ?)',
      [key, field, ts],
    );
  }
  async readOutbox() {
    return (await rows('SELECT id, record FROM SyncOutbox ORDER BY id')).map(
      r => ({
        id: r.id as number,
        record: JSON.parse(r.record) as SyncRecord,
      }),
    );
  }
  async writeOutbox(record: SyncRecord) {
    const key = recordKey(record);
    await dbManager.writeRaw(async tx => {
      const existing = (
        await tx.execute('SELECT record FROM SyncOutbox WHERE key = ?', [key])
      ).rows?.[0];
      const merged = existing
        ? mergeRecords(JSON.parse(existing.record as string), record)
        : record;
      await tx.execute('DELETE FROM SyncOutbox WHERE key = ?', [key]);
      await tx.execute('INSERT INTO SyncOutbox (key, record) VALUES (?, ?)', [
        key,
        JSON.stringify(merged),
      ]);
    });
  }
  async deleteOutbox(ids: number[]) {
    await dbManager.writeRaw(async tx => {
      for (const id of ids) {
        await tx.execute('DELETE FROM SyncOutbox WHERE id = ?', [id]);
      }
    });
  }
  async outboxSize(): Promise<number> {
    return (await first('SELECT COUNT(*) AS n FROM SyncOutbox'))?.n ?? 0;
  }

  // ---------- applying remote changes (triggers muted by "applying") ----------

  private applying<T>(
    fn: (exec: (sql: string, p?: any[]) => Promise<Row[]>) => Promise<T>,
  ) {
    return dbManager.writeRaw(async tx => {
      const exec = async (sql: string, p: any[] = []) =>
        ((await tx.execute(sql, p)).rows ?? []) as Row[];
      await exec(
        "INSERT OR REPLACE INTO SyncMeta (key, value) VALUES ('applying', '1')",
      );
      try {
        return await fn(exec);
      } finally {
        await exec("DELETE FROM SyncMeta WHERE key = 'applying'");
      }
    });
  }

  private async novelId(
    exec: (sql: string, p?: any[]) => Promise<Row[]>,
    pluginId: string,
    path: string,
    name: string,
    cover?: string | null,
  ): Promise<number> {
    const found = (
      await exec('SELECT id FROM Novel WHERE pluginId = ? AND path = ?', [
        pluginId,
        path,
      ])
    )[0];
    if (found) return found.id;
    await exec(
      'INSERT INTO Novel (pluginId, path, name, cover, inLibrary) VALUES (?, ?, ?, ?, 0)',
      [pluginId, path, name, cover ?? null],
    );
    const id = (
      await exec('SELECT id FROM Novel WHERE pluginId = ? AND path = ?', [
        pluginId,
        path,
      ])
    )[0].id;
    await exec('INSERT OR IGNORE INTO SyncStub (novelId) VALUES (?)', [id]);
    return id;
  }

  async applyNovel(rec: NovelRecord, f: NovelFields) {
    await this.applying(async exec => {
      const id = await this.novelId(
        exec,
        rec.pluginId,
        rec.novelPath,
        rec.m.name,
        rec.m.cover,
      );
      await this.applyDays(exec, id, f);
      if (f.inLibrary !== undefined) {
        await exec('UPDATE Novel SET inLibrary = ? WHERE id = ?', [
          f.inLibrary ? 1 : 0,
          id,
        ]);
      }
      if (f.categories !== undefined) {
        const ids: number[] = [];
        for (const name of f.categories) {
          if (name === 'Default') {
            ids.push(DEFAULT_CATEGORY_ID);
            continue;
          }
          let cat = (
            await exec('SELECT id FROM Category WHERE name = ?', [name])
          )[0];
          if (!cat) {
            await exec('INSERT INTO Category (name) VALUES (?)', [name]);
            cat = (
              await exec('SELECT id FROM Category WHERE name = ?', [name])
            )[0];
          }
          ids.push(cat.id);
        }
        // Keep the built-in "Local" category for local novels.
        await exec(
          'DELETE FROM NovelCategory WHERE novelId = ? AND categoryId != ?',
          [id, LOCAL_CATEGORY_ID],
        );
        for (const c of ids.length ? ids : [DEFAULT_CATEGORY_ID]) {
          await exec(
            'INSERT OR IGNORE INTO NovelCategory (novelId, categoryId) VALUES (?, ?)',
            [id, c],
          );
        }
      }
    });
  }

  async applyChapter(rec: ChapterRecord, f: ChapterFields) {
    await this.applying(async exec => {
      const novelId = await this.novelId(
        exec,
        rec.pluginId,
        rec.novelPath,
        rec.m.novelName,
      );
      let ch = (
        await exec('SELECT id FROM Chapter WHERE novelId = ? AND path = ?', [
          novelId,
          rec.chapterPath,
        ])
      )[0];
      if (!ch) {
        await exec(
          'INSERT INTO Chapter (novelId, path, name, page, position) VALUES (?, ?, ?, ?, ?)',
          [
            novelId,
            rec.chapterPath,
            rec.m.name,
            rec.m.page ?? '1',
            rec.m.position ?? 0,
          ],
        );
        ch = (
          await exec('SELECT id FROM Chapter WHERE novelId = ? AND path = ?', [
            novelId,
            rec.chapterPath,
          ])
        )[0];
      }
      const sets: string[] = [];
      const params: any[] = [];
      if (f.unread !== undefined) {
        sets.push('unread = ?');
        params.push(f.unread ? 1 : 0);
      }
      if (f.progress !== undefined) {
        sets.push('progress = ?');
        params.push(f.progress);
      }
      if (f.bookmark !== undefined) {
        sets.push('bookmark = ?');
        params.push(f.bookmark ? 1 : 0);
      }
      if (f.readTime !== undefined) {
        sets.push('readTime = ?');
        params.push(isoToLocal(f.readTime));
      }
      if (sets.length) {
        await exec(`UPDATE Chapter SET ${sets.join(', ')} WHERE id = ?`, [
          ...params,
          ch.id,
        ]);
      }
      await this.applyTime(exec, ch.id, f);
    });
  }

  /** Other devices' chapter time: add what changed since their last total. */
  private async applyTime(
    exec: (sql: string, p?: any[]) => Promise<Row[]>,
    chapterId: number,
    f: ChapterFields,
  ) {
    const me = await this.getDeviceId();
    for (const [field, value] of Object.entries(f)) {
      const parsed = parseTimeField(field);
      if (parsed?.kind !== 'time' || parsed.device === me) continue;
      const ms = Math.max(0, Math.round(Number(value) || 0));
      const old =
        (
          await exec(
            'SELECT ms FROM SyncRemoteTime WHERE chapterId = ? AND device = ?',
            [chapterId, parsed.device],
          )
        )[0]?.ms ?? 0;
      if (ms === old) continue;
      await exec(
        'INSERT OR REPLACE INTO SyncRemoteTime (chapterId, device, ms) VALUES (?, ?, ?)',
        [chapterId, parsed.device, ms],
      );
      await exec(
        'UPDATE Chapter SET timeSpent = MAX(0, COALESCE(timeSpent, 0) + ?) WHERE id = ?',
        [ms - old, chapterId],
      );
    }
  }

  /** Other devices' daily time for a novel, added into ReadingDay. */
  private async applyDays(
    exec: (sql: string, p?: any[]) => Promise<Row[]>,
    novelId: number,
    f: NovelFields,
  ) {
    const me = await this.getDeviceId();
    for (const [field, value] of Object.entries(f)) {
      const parsed = parseTimeField(field);
      if (parsed?.kind !== 'day' || parsed.device === me) continue;
      const ms = Math.max(0, Math.round(Number(value) || 0));
      const old =
        (
          await exec(
            'SELECT ms FROM SyncRemoteDay WHERE day = ? AND novelId = ? AND device = ?',
            [parsed.day, novelId, parsed.device],
          )
        )[0]?.ms ?? 0;
      if (ms === old) continue;
      await exec(
        'INSERT OR REPLACE INTO SyncRemoteDay (day, novelId, device, ms) VALUES (?, ?, ?, ?)',
        [parsed.day, novelId, parsed.device, ms],
      );
      // Two steps: an upsert's excluded value can't carry a decrease.
      await exec(
        'INSERT OR IGNORE INTO ReadingDay (day, novelId, ms) VALUES (?, ?, 0)',
        [parsed.day, novelId],
      );
      await exec(
        'UPDATE ReadingDay SET ms = MAX(0, ms + ?) WHERE day = ? AND novelId = ?',
        [ms - old, parsed.day, novelId],
      );
    }
  }

  /** This device's own reading time for a chapter (total minus others'). */
  private async ownChapterMs(chapterId: number): Promise<number> {
    const r = await first(
      `SELECT COALESCE(c.timeSpent, 0) -
         COALESCE((SELECT SUM(ms) FROM SyncRemoteTime WHERE chapterId = c.id), 0) AS ms
       FROM Chapter c WHERE c.id = ?`,
      [chapterId],
    );
    return Math.max(0, r?.ms ?? 0);
  }

  /** This device's own daily times for a novel, from a day on. */
  private async ownDays(novelId: number, fromDay = '0000-00-00') {
    const me = await this.getDeviceId();
    const r = await rows(
      `SELECT d.day, d.ms - COALESCE((SELECT SUM(ms) FROM SyncRemoteDay r
         WHERE r.day = d.day AND r.novelId = d.novelId), 0) AS ms
       FROM ReadingDay d WHERE d.novelId = ? AND d.day >= ?`,
      [novelId, fromDay],
    );
    const values: NovelFields = {};
    for (const d of r) {
      if (d.ms > 0) values[dayField(me, d.day)] = d.ms;
    }
    return values;
  }

  /**
   * Queues this device's reading time (all chapters and days). Runs when sync
   * is turned on, and once after the update that added time sync: then it
   * also re-reads the other devices' files, because an older version may
   * already have seen (and skipped) their time fields.
   */
  async seedTime(engine: SyncEngine, rereadOthers = false) {
    if (rereadOthers) {
      await write('DELETE FROM SyncCursor');
      await write(
        "DELETE FROM SyncClock WHERE field LIKE 'time:%' OR field LIKE 'day:%'",
      );
    }
    const me = await this.getDeviceId();
    const chapters = await rows(
      `SELECT c.id, c.path, c.name, c.page, c.position,
         n.pluginId, n.path AS novelPath, n.name AS novelName
       FROM Chapter c JOIN Novel n ON n.id = c.novelId
       WHERE COALESCE(c.timeSpent, 0) > 0`,
    );
    for (const ch of chapters) {
      const ms = await this.ownChapterMs(ch.id);
      if (ms <= 0) continue;
      await engine.recordChapter(
        {
          pluginId: ch.pluginId,
          novelPath: ch.novelPath,
          chapterPath: ch.path,
        },
        {
          novelName: ch.novelName,
          name: ch.name,
          page: ch.page,
          position: ch.position,
        },
        { [timeField(me)]: ms },
      );
    }
    const novels = await rows(
      `SELECT DISTINCT n.id, n.pluginId, n.path, n.name, n.cover
       FROM ReadingDay d JOIN Novel n ON n.id = d.novelId`,
    );
    for (const novel of novels) {
      const values = await this.ownDays(novel.id);
      if (!Object.keys(values).length) continue;
      await engine.recordNovel(
        { pluginId: novel.pluginId, novelPath: novel.path },
        {
          name: novel.name,
          cover: novel.cover?.startsWith('http') ? novel.cover : null,
        },
        values,
      );
    }
    await this.setMeta('timeSync', '1');
  }

  // ---------- extensions and repositories ----------

  async listItems(
    kind: ItemKind,
  ): Promise<Record<string, Record<string, unknown>>> {
    if (kind === 'plugin') {
      const installed =
        getMMKVObject<PluginItem[]>(INSTALLED_PLUGINS_KEY) ?? [];
      return Object.fromEntries(
        installed.map(p => [
          p.id,
          {
            id: p.id,
            name: p.name,
            site: p.site,
            lang: p.lang,
            version: p.version,
            url: p.url,
            iconUrl: p.iconUrl,
            customJS: p.customJS,
            customCSS: p.customCSS,
          },
        ]),
      );
    }
    const repos = await getRepositoriesFromDb();
    return Object.fromEntries(repos.map(r => [r.url, {}]));
  }

  /** Same steps as usePlugins().installPlugin / uninstallPlugin. */
  async applyItem(rec: ItemRecord, present: boolean) {
    if (rec.kind === 'repo') {
      const existing = (await getRepositoriesFromDb()).find(
        r => r.url === rec.id,
      );
      if (present && !existing) await createRepository(rec.id);
      if (!present && existing) await deleteRepositoryById(existing.id);
      return;
    }
    const installed = getMMKVObject<PluginItem[]>(INSTALLED_PLUGINS_KEY) ?? [];
    const has = installed.some(p => p.id === rec.id);
    if (present && !has) {
      const item = { ...(rec.m as unknown as PluginItem), id: rec.id };
      if (!item.url) throw new Error(`No download URL for extension ${rec.id}`);
      const source = await installPlugin(item);
      if (!source) throw new Error(`Could not install extension ${rec.id}`);
      const latest = getMMKVObject<PluginItem[]>(INSTALLED_PLUGINS_KEY) ?? [];
      setMMKVObject(INSTALLED_PLUGINS_KEY, [
        ...latest.filter(p => p.id !== rec.id),
        {
          ...item,
          version: source.version,
          hasUpdate: false,
          hasSettings: !!source.pluginSettings,
        },
      ]);
    } else if (!present && has) {
      await uninstallPlugin({
        ...(rec.m as unknown as PluginItem),
        id: rec.id,
      });
      setMMKVObject(
        INSTALLED_PLUGINS_KEY,
        installed.filter(p => p.id !== rec.id),
      );
    }
  }

  // ---------- local changes ----------

  /** Turns rows logged by the triggers into engine records. */
  async drainDirty(engine: SyncEngine): Promise<number> {
    const me = await this.getDeviceId();
    const dirty = await rows(
      'SELECT id, kind, rowId, fields, ms FROM SyncDirty ORDER BY id LIMIT 5000',
    );
    if (!dirty.length) return 0;
    // Merge per row: union of fields, newest time.
    const merged = new Map<
      string,
      {
        kind: string;
        rowId: number;
        fields: Set<string>;
        ms: number;
        minMs: number;
        id: number;
      }
    >();
    for (const d of dirty) {
      const k = `${d.kind}:${d.rowId}`;
      const m = merged.get(k) ?? {
        kind: d.kind,
        rowId: d.rowId,
        fields: new Set<string>(),
        ms: 0,
        minMs: Number(d.ms),
        id: d.id,
      };
      String(d.fields)
        .split(',')
        .forEach(f => m.fields.add(f));
      m.ms = Math.max(m.ms, Number(d.ms));
      m.minMs = Math.min(m.minMs, Number(d.ms));
      m.id = Math.max(m.id, d.id);
      merged.set(k, m);
    }
    for (const m of merged.values()) {
      // Clock from the moment of the change, so offline edits keep their real time.
      const ts = `${String(m.ms).padStart(15, '0')}-${String(
        m.id % 10000,
      ).padStart(4, '0')}-${me}`;
      if (m.kind === 'c') {
        const ch = await first(
          `SELECT c.*, n.pluginId, n.path AS novelPath, n.name AS novelName
           FROM Chapter c JOIN Novel n ON n.id = c.novelId WHERE c.id = ?`,
          [m.rowId],
        );
        if (!ch) continue;
        const values: ChapterFields = {};
        if (m.fields.has('unread')) values.unread = !!ch.unread;
        if (m.fields.has('progress')) values.progress = ch.progress ?? null;
        if (m.fields.has('bookmark')) values.bookmark = !!ch.bookmark;
        if (m.fields.has('readTime')) values.readTime = localToIso(ch.readTime);
        if (m.fields.has('time')) {
          values[timeField(me)] = await this.ownChapterMs(ch.id);
        }
        await engine.recordChapter(
          {
            pluginId: ch.pluginId,
            novelPath: ch.novelPath,
            chapterPath: ch.path,
          },
          {
            novelName: ch.novelName,
            name: ch.name,
            page: ch.page,
            position: ch.position,
          },
          values,
          ts,
        );
      } else {
        const novel = await first('SELECT * FROM Novel WHERE id = ?', [
          m.rowId,
        ]);
        if (!novel) continue;
        const values: NovelFields = {};
        if (m.fields.has('inLibrary')) values.inLibrary = !!novel.inLibrary;
        if (m.fields.has('categories')) {
          values.categories = await this.categoryNames(novel.id);
        }
        if (m.fields.has('days')) {
          // Days changed since the first logged change (a day back for
          // reading across midnight).
          Object.assign(
            values,
            await this.ownDays(novel.id, localDay(m.minMs - 86400000)),
          );
        }
        await engine.recordNovel(
          { pluginId: novel.pluginId, novelPath: novel.path },
          {
            name: novel.name,
            cover: novel.cover?.startsWith('http') ? novel.cover : null,
          },
          values,
          ts,
        );
      }
    }
    const maxId = dirty[dirty.length - 1].id;
    await write('DELETE FROM SyncDirty WHERE id <= ?', [maxId]);
    return merged.size;
  }

  private async categoryNames(novelId: number): Promise<string[]> {
    const r = await rows(
      `SELECT c.id, c.name FROM NovelCategory nc JOIN Category c ON c.id = nc.categoryId
       WHERE nc.novelId = ? AND c.id != ? ORDER BY c.sort, c.id`,
      [novelId, LOCAL_CATEGORY_ID],
    );
    return r.map(c => (c.id === DEFAULT_CATEGORY_ID ? 'Default' : c.name));
  }

  /** Queues the whole library once, timestamped by when things happened. */
  async seed(engine: SyncEngine) {
    const me = await this.getDeviceId();
    const novels = await rows('SELECT * FROM Novel WHERE inLibrary = 1');
    for (const novel of novels) {
      const id = { pluginId: novel.pluginId, novelPath: novel.path };
      await engine.recordNovel(
        id,
        {
          name: novel.name,
          cover: novel.cover?.startsWith('http') ? novel.cover : null,
        },
        { inLibrary: true, categories: await this.categoryNames(novel.id) },
        historicTimestamp(localToIso(novel.lastReadAt), me),
      );
      const chapters = await rows(
        `SELECT * FROM Chapter WHERE novelId = ?
           AND (unread = 0 OR COALESCE(progress, 0) > 0 OR bookmark = 1 OR readTime IS NOT NULL)`,
        [novel.id],
      );
      for (const ch of chapters) {
        const readTime = localToIso(ch.readTime);
        await engine.recordChapter(
          { ...id, chapterPath: ch.path },
          {
            novelName: novel.name,
            name: ch.name,
            page: ch.page,
            position: ch.position,
          },
          {
            unread: !!ch.unread,
            progress: ch.progress ?? null,
            bookmark: !!ch.bookmark,
            readTime,
          },
          historicTimestamp(readTime, me),
        );
      }
    }
    await write('DELETE FROM SyncDirty');
    await this.seedTime(engine);
  }
}
