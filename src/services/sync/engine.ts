// LNReader sync engine — shared, dependency-free TypeScript.
// The same file is used by LNReader Desktop and the LNReader Android fork;
// keep it free of platform imports. Each app supplies a SyncStore (its
// database) and a SyncTransport (Google Drive, a folder...).
//
// Model
// -----
// * Every syncable value is a field of an entity, identified by a stable key
//   built from the source (pluginId + paths), never by database ids.
// * Each field is a last-writer-wins register: the value with the greatest
//   timestamp wins. Timestamps are hybrid clocks ("<ms>-<counter>-<device>"),
//   so they compare as strings and never tie between devices.
// * Each device appends immutable batch files named
//   lnrsync-v1-<deviceId>-<seq>.json and only ever reads other devices'
//   files, so devices never overwrite each other's data.
// * Installed extensions and repositories are "items" (present or not). They
//   are found by comparing the app's current list with the list seen at the
//   previous sync, so the apps need no hooks where they install things.
// * When a device has many files of its own it folds them into one snapshot
//   batch (same format, higher seq) and deletes the old ones.

export const SYNC_FORMAT = 1;
const FILE_RE = /^lnrsync-v1-([A-Za-z0-9_]+)-(\d{8})\.json$/;

export type EntityType = 'novel' | 'chapter' | 'item';
export type ItemKind = 'plugin' | 'repo';

export interface NovelFields {
  inLibrary?: boolean;
  /** Category names (the default category is "Default"). */
  categories?: string[];
  /** Milliseconds one device read this novel on one local day (dayField). */
  [day: `day:${string}`]: number | undefined;
}
export interface ChapterFields {
  unread?: boolean;
  progress?: number | null;
  bookmark?: boolean;
  readTime?: string | null;
  /** Milliseconds one device spent on this chapter (timeField). */
  [time: `time:${string}`]: number | undefined;
}

// Reading time is a counter, which last-writer-wins can't merge. So each
// device publishes only its OWN totals, in fields named after itself that no
// other device ever writes, and the receiver adds up all devices' totals.
// Older app versions ignore these fields.

/** Field holding a device's own reading time for a chapter. */
export const timeField = (device: string) => `time:${device}` as const;
/** Field holding a device's own reading time for a novel on a local day. */
export const dayField = (device: string, day: string) =>
  `day:${device}:${day}` as const;
/** Splits a time/day field into its device (and day), or null. */
export function parseTimeField(
  field: string,
): { kind: 'time' | 'day'; device: string; day?: string } | null {
  const t = /^time:([A-Za-z0-9_]+)$/.exec(field);
  if (t) return { kind: 'time', device: t[1] };
  const d = /^day:([A-Za-z0-9_]+):(\d{4}-\d{2}-\d{2})$/.exec(field);
  if (d) return { kind: 'day', device: d[1], day: d[2] };
  return null;
}

/** Metadata needed to create the entity on a device that doesn't have it. */
export interface NovelMeta {
  name: string;
  cover?: string | null;
}
export interface ChapterMeta {
  novelName: string;
  name: string;
  page?: string | null;
  position?: number | null;
}

export interface NovelRecord {
  t: 'novel';
  pluginId: string;
  novelPath: string;
  m: NovelMeta;
  /** field -> [value, timestamp] */
  f: { [K in keyof NovelFields]?: [NovelFields[K], string] };
}
export interface ChapterRecord {
  t: 'chapter';
  pluginId: string;
  novelPath: string;
  chapterPath: string;
  m: ChapterMeta;
  f: { [K in keyof ChapterFields]?: [ChapterFields[K], string] };
}
/** An installed extension (m = its repository entry) or a repository (m = {}). */
export interface ItemRecord {
  t: 'item';
  kind: ItemKind;
  id: string;
  m: Record<string, unknown>;
  f: { present?: [boolean, string] };
}
export type SyncRecord = NovelRecord | ChapterRecord | ItemRecord;

export interface BatchFile {
  v: number;
  device: string;
  deviceName?: string;
  seq: number;
  created: string;
  /** True when this batch replaces all of the device's earlier batches. */
  snapshot?: boolean;
  records: SyncRecord[];
}

export const recordKey = (
  r:
    | (Pick<ChapterRecord, 'pluginId' | 'novelPath'> & {
        chapterPath?: string;
        t?: 'novel' | 'chapter';
      })
    | Pick<ItemRecord, 't' | 'kind' | 'id'>,
): string => {
  if (r.t === 'item') return `i\u0000${r.kind}\u0000${r.id}`;
  return r.chapterPath === undefined
    ? `n\u0000${r.pluginId}\u0000${r.novelPath}`
    : `c\u0000${r.pluginId}\u0000${r.novelPath}\u0000${r.chapterPath}`;
};

/** Storage the engine needs from the app (its database). All async. */
export interface SyncStore {
  getDeviceId(): Promise<string>;
  /** Last batch seq this device wrote (0 if none). */
  getOwnSeq(): Promise<number>;
  setOwnSeq(seq: number): Promise<void>;
  getCursor(device: string): Promise<number>;
  setCursor(device: string, seq: number): Promise<void>;
  /** Timestamp of the current local value of a field, or null if never set. */
  getClock(key: string, field: string): Promise<string | null>;
  setClock(key: string, field: string, ts: string): Promise<void>;
  /** Pending local changes, already merged per entity. */
  readOutbox(): Promise<{ id: number; record: SyncRecord }[]>;
  /** Merges a change into the outbox (one row per entity). */
  writeOutbox(record: SyncRecord): Promise<void>;
  deleteOutbox(ids: number[]): Promise<void>;
  /** Writes remote values into the app's tables. Must NOT call recordChange. */
  applyNovel(record: NovelRecord, fields: NovelFields): Promise<void>;
  applyChapter(record: ChapterRecord, fields: ChapterFields): Promise<void>;
  /** Small key/value settings storage. */
  getMeta(key: string): Promise<string | null> | string | null;
  setMeta(key: string, value: string | null): Promise<void> | void;
  /** Current extensions / repositories: id -> metadata. Optional. */
  listItems?(kind: ItemKind): Promise<Record<string, Record<string, unknown>>>;
  /** Installs/removes an extension or repository. */
  applyItem?(record: ItemRecord, present: boolean): Promise<void>;
}

export interface RemoteFile {
  id: string;
  name: string;
}

/** Where batch files live. */
export interface SyncTransport {
  list(): Promise<RemoteFile[]>;
  read(file: RemoteFile): Promise<string>;
  write(name: string, content: string): Promise<void>;
  /** Needed for compaction; without it a device keeps all its files. */
  remove?(file: RemoteFile): Promise<void>;
  /**
   * Cheap check: did another device add files since the last call? The
   * first call always answers true. Files of `ownDevice` are ignored.
   */
  hasChanges?(ownDevice: string): Promise<boolean>;
}

// ---------------------------------------------------------------- clocks --

const pad = (n: number, w: number) => String(n).padStart(w, '0');

export class HybridClock {
  private lastMs = 0;
  private counter = 0;
  constructor(private device: string) {}

  now(): string {
    const ms = Date.now();
    if (ms > this.lastMs) {
      this.lastMs = ms;
      this.counter = 0;
    } else {
      this.counter++;
    }
    return `${pad(this.lastMs, 15)}-${pad(this.counter, 4)}-${this.device}`;
  }

  /** Keeps local time ahead of anything seen from other devices. */
  observe(ts: string) {
    const ms = Number(ts.slice(0, 15));
    if (ms > this.lastMs) {
      this.lastMs = ms;
      this.counter = Number(ts.slice(16, 20));
    }
  }
}

/**
 * Timestamp for data that existed before sync was turned on: when it
 * actually happened (e.g. a chapter's readTime), or the epoch if unknown,
 * so that old states never beat real changes made elsewhere.
 */
export function historicTimestamp(
  iso: string | null | undefined,
  device: string,
): string {
  const ms = iso ? Date.parse(iso) : NaN;
  return `${pad(Number.isFinite(ms) ? ms : 0, 15)}-0000-${device}`;
}

// ---------------------------------------------------------------- engine --

export interface SyncResult {
  pulledFiles: number;
  appliedFields: number;
  pushedRecords: number;
  devices: string[];
  /** Set when a quick sync found nothing to do and skipped the full sync. */
  skipped?: boolean;
  /** Files folded into a snapshot during this sync. */
  compacted?: number;
}

/** A device folds its own files into one snapshot once it has this many. */
export const COMPACT_AFTER = 40;
const ITEM_KINDS: ItemKind[] = ['repo', 'plugin'];

export class SyncEngine {
  private clock: HybridClock | null = null;
  private running: Promise<SyncResult> | null = null;

  constructor(private store: SyncStore, private deviceName = '') {}

  private async getClock() {
    if (!this.clock) {
      this.clock = new HybridClock(await this.store.getDeviceId());
    }
    return this.clock;
  }

  /**
   * Records a local change. `ts` defaults to now; pass historicTimestamp()
   * when seeding existing data.
   */
  async recordNovel(
    id: { pluginId: string; novelPath: string },
    meta: NovelMeta,
    fields: NovelFields,
    ts?: string,
  ) {
    const clock = await this.getClock();
    const stamp = ts ?? clock.now();
    const rec: NovelRecord = { t: 'novel', ...id, m: meta, f: {} };
    const key = recordKey(id);
    for (const [field, value] of Object.entries(fields)) {
      if (value === undefined) continue;
      if (ts) {
        // Seeding: never replace a newer timestamp already known locally.
        const existing = await this.store.getClock(key, field);
        if (existing && existing >= stamp) continue;
      }
      (rec.f as Record<string, unknown>)[field] = [value, stamp];
      await this.store.setClock(key, field, stamp);
    }
    if (Object.keys(rec.f).length) await this.store.writeOutbox(rec);
  }

  async recordChapter(
    id: { pluginId: string; novelPath: string; chapterPath: string },
    meta: ChapterMeta,
    fields: ChapterFields,
    ts?: string,
  ) {
    const clock = await this.getClock();
    const stamp = ts ?? clock.now();
    const rec: ChapterRecord = { t: 'chapter', ...id, m: meta, f: {} };
    const key = recordKey(id);
    for (const [field, value] of Object.entries(fields)) {
      if (value === undefined) continue;
      if (ts) {
        const existing = await this.store.getClock(key, field);
        if (existing && existing >= stamp) continue;
      }
      (rec.f as Record<string, unknown>)[field] = [value, stamp];
      await this.store.setClock(key, field, stamp);
    }
    if (Object.keys(rec.f).length) await this.store.writeOutbox(rec);
  }

  async recordItem(
    kind: ItemKind,
    id: string,
    meta: Record<string, unknown>,
    present: boolean,
    ts?: string,
  ) {
    const clock = await this.getClock();
    const stamp = ts ?? clock.now();
    const rec: ItemRecord = { t: 'item', kind, id, m: meta, f: {} };
    const key = recordKey(rec);
    if (ts) {
      const existing = await this.store.getClock(key, 'present');
      if (existing && existing >= stamp) return;
    }
    rec.f.present = [present, stamp];
    await this.store.setClock(key, 'present', stamp);
    await this.store.writeOutbox(rec);
  }

  /**
   * Records extensions/repositories added or removed since the last sync.
   * The first scan stamps everything with the epoch, so it never undoes a
   * removal made on another device.
   */
  async scanItems(): Promise<number> {
    if (!this.store.listItems) return 0;
    const me = await this.store.getDeviceId();
    let changes = 0;
    for (const kind of ITEM_KINDS) {
      const current = await this.store.listItems(kind);
      const knownRaw = await this.store.getMeta(`items:${kind}`);
      if (knownRaw === null) {
        for (const [id, meta] of Object.entries(current)) {
          await this.recordItem(
            kind,
            id,
            meta,
            true,
            historicTimestamp(null, me),
          );
          changes++;
        }
      } else {
        const known = new Set(JSON.parse(knownRaw) as string[]);
        for (const [id, meta] of Object.entries(current)) {
          if (known.has(id)) continue;
          await this.recordItem(kind, id, meta, true);
          changes++;
        }
        for (const id of known) {
          if (id in current) continue;
          await this.recordItem(kind, id, {}, false);
          changes++;
        }
      }
      await this.store.setMeta(
        `items:${kind}`,
        JSON.stringify(Object.keys(current)),
      );
    }
    return changes;
  }

  /** Pull other devices' batches, apply newer values, push local changes. */
  sync(transport: SyncTransport): Promise<SyncResult> {
    // One sync at a time; callers share the running one.
    if (!this.running) {
      this.running = this.doSync(transport).finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  /**
   * Like sync(), but first asks the transport whether anything changed, so
   * it can run every minute for almost nothing.
   */
  async quickSync(transport: SyncTransport): Promise<SyncResult> {
    if (this.running) return this.running;
    if (transport.hasChanges) {
      await this.scanItems();
      const pending = (await this.store.readOutbox()).length;
      const me = await this.store.getDeviceId();
      if (!pending && !(await transport.hasChanges(me))) {
        return {
          pulledFiles: 0,
          appliedFields: 0,
          pushedRecords: 0,
          devices: [],
          skipped: true,
        };
      }
    }
    return this.sync(transport);
  }

  private async doSync(transport: SyncTransport): Promise<SyncResult> {
    const me = await this.store.getDeviceId();
    const clock = await this.getClock();
    const result: SyncResult = {
      pulledFiles: 0,
      appliedFields: 0,
      pushedRecords: 0,
      devices: [],
    };
    await this.scanItems();

    // ---- pull ----
    const files = (await transport.list())
      .map(f => {
        const m = FILE_RE.exec(f.name);
        return m ? { file: f, device: m[1], seq: Number(m[2]) } : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) =>
        a.device === b.device ? a.seq - b.seq : a.device < b.device ? -1 : 1,
      );

    const devices = new Set<string>();
    let ownMax = 0;
    let ownCount = 0;
    for (const { file, device, seq } of files) {
      devices.add(device);
      if (device === me) {
        ownMax = Math.max(ownMax, seq);
        ownCount++;
        continue;
      }
      const cursor = await this.store.getCursor(device);
      if (seq <= cursor) continue;
      const batch = JSON.parse(await transport.read(file)) as BatchFile;
      if (batch.v > SYNC_FORMAT) {
        throw new Error(
          `Another device uses a newer sync format (${batch.v}). Update this app.`,
        );
      }
      for (const rec of batch.records) {
        result.appliedFields += await this.applyRecord(rec, clock);
      }
      await this.store.setCursor(device, seq);
      result.pulledFiles++;
    }
    result.devices = [...devices];
    // Extensions/repositories installed or removed by the pull are now part
    // of this device's lists; don't report them back as local changes.
    await this.rememberItems();

    // ---- push ----
    const outbox = await this.store.readOutbox();
    if (outbox.length) {
      // If this device's data was restored from an older copy, continue
      // numbering after what's already uploaded.
      const seq = Math.max(await this.store.getOwnSeq(), ownMax) + 1;
      const batch: BatchFile = {
        v: SYNC_FORMAT,
        device: me,
        deviceName: this.deviceName,
        seq,
        created: new Date().toISOString(),
        records: outbox.map(o => o.record),
      };
      await transport.write(
        `lnrsync-v1-${me}-${pad(seq, 8)}.json`,
        JSON.stringify(batch),
      );
      await this.store.setOwnSeq(seq);
      await this.store.deleteOutbox(outbox.map(o => o.id));
      result.pushedRecords = outbox.length;
      ownCount++;
    }

    if (transport.remove && ownCount >= COMPACT_AFTER) {
      result.compacted = await this.compact(transport, me);
    }
    return result;
  }

  private async rememberItems() {
    if (!this.store.listItems) return;
    for (const kind of ITEM_KINDS) {
      await this.store.setMeta(
        `items:${kind}`,
        JSON.stringify(Object.keys(await this.store.listItems(kind))),
      );
    }
  }

  /**
   * Folds this device's batches into one snapshot with the next seq, then
   * deletes the old files. Other devices read the snapshot like any batch;
   * values keep their original timestamps, so re-reading them is harmless.
   */
  private async compact(transport: SyncTransport, me: string): Promise<number> {
    const own = (await transport.list())
      .map(f => {
        const m = FILE_RE.exec(f.name);
        return m && m[1] === me ? { file: f, seq: Number(m[2]) } : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => a.seq - b.seq);
    if (own.length < 2) return 0;
    const merged = new Map<string, SyncRecord>();
    for (const { file } of own) {
      const batch = JSON.parse(await transport.read(file)) as BatchFile;
      for (const rec of batch.records) {
        const key = recordKey(rec);
        const prev = merged.get(key);
        merged.set(key, prev ? mergeRecords(prev, rec) : rec);
      }
    }
    const seq =
      Math.max(await this.store.getOwnSeq(), own[own.length - 1].seq) + 1;
    const snapshot: BatchFile = {
      v: SYNC_FORMAT,
      device: me,
      deviceName: this.deviceName,
      seq,
      created: new Date().toISOString(),
      snapshot: true,
      records: [...merged.values()],
    };
    // Write first, delete after: a device reading in between sees both.
    await transport.write(
      `lnrsync-v1-${me}-${pad(seq, 8)}.json`,
      JSON.stringify(snapshot),
    );
    await this.store.setOwnSeq(seq);
    for (const { file } of own) await transport.remove!(file);
    return own.length;
  }

  /** Applies the fields of a remote record that are newer than local ones. */
  private async applyRecord(
    rec: SyncRecord,
    clock: HybridClock,
  ): Promise<number> {
    const key = recordKey(rec);
    const newer: Record<string, unknown> = {};
    const stamps: [string, string][] = [];
    for (const [field, pair] of Object.entries(rec.f)) {
      if (!pair) continue;
      const [value, ts] = pair as [unknown, string];
      clock.observe(ts);
      const local = await this.store.getClock(key, field);
      if (local && local >= ts) continue;
      newer[field] = value;
      stamps.push([field, ts]);
    }
    if (!stamps.length) return 0;
    if (rec.t === 'novel') {
      await this.store.applyNovel(rec, newer as NovelFields);
    } else if (rec.t === 'chapter') {
      await this.store.applyChapter(rec, newer as ChapterFields);
    } else if (rec.t === 'item' && this.store.applyItem) {
      try {
        await this.store.applyItem(rec, !!newer.present);
      } catch {
        // e.g. an extension that can't be downloaded right now: leave the
        // clock alone so a later sync of a newer record can try again.
        return 0;
      }
    } else {
      return 0;
    }
    for (const [field, ts] of stamps) await this.store.setClock(key, field, ts);
    return stamps.length;
  }
}

/** Merges a newer record for the same entity into an outbox entry. */
export function mergeRecords<T extends SyncRecord>(older: T, newer: T): T {
  const f: Record<string, [unknown, string]> = {
    ...(older.f as Record<string, [unknown, string]>),
  };
  for (const [field, pair] of Object.entries(
    newer.f as Record<string, [unknown, string]>,
  )) {
    if (!pair) continue;
    if (!f[field] || f[field][1] <= pair[1]) f[field] = pair;
  }
  return { ...newer, f } as T;
}

/** A random device id: letters and digits only (it appears in file names). */
export function newDeviceId(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let id = '';
  for (let i = 0; i < 12; i++) {
    id += chars[Math.floor(Math.random() * chars.length)];
  }
  return id;
}
