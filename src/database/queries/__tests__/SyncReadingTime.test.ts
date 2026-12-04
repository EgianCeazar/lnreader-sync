/**
 * Reading time in sync: what the phone sends (its own time only) and how it
 * adds other devices' time to its totals.
 */

import './mockDb';
import { setupTestDatabase, getTestDb, teardownTestDatabase } from './setup';
import { clearAllTables, insertTestChapter, insertTestNovel } from './testData';

import { increaseTimeSpent } from '../ChapterQueries';
import { createSyncTables } from '@services/sync/schema';
import type {
  ChapterRecord,
  NovelRecord,
  SyncEngine,
  SyncRecord,
} from '@services/sync/engine';

jest.mock('@plugins/pluginManager', () => ({
  INSTALLED_PLUGINS_KEY: 'INSTALLED_PLUGINS',
  installPlugin: jest.fn(),
  uninstallPlugin: jest.fn(),
}));
jest.mock('@utils/mmkv/mmkv', () => ({
  getMMKVObject: jest.fn(() => []),
  setMMKVObject: jest.fn(),
}));
jest.mock('@database/queries/RepositoryQueries', () => ({
  createRepository: jest.fn(),
  deleteRepositoryById: jest.fn(),
  getRepositoriesFromDb: jest.fn(() => []),
}));

 
const { AndroidStore } =
  require('@services/sync/androidStore') as typeof import('@services/sync/androidStore');

const MIN = 60 * 1000;
const today = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

/** Captures what drainDirty/seedTime hand to the engine. */
const fakeEngine = () => {
  const records: SyncRecord[] = [];
  const engine = {
    recordChapter: async (id: any, m: any, f: any) => {
      records.push({ t: 'chapter', ...id, m, f } as SyncRecord);
    },
    recordNovel: async (id: any, m: any, f: any) => {
      records.push({ t: 'novel', ...id, m, f } as SyncRecord);
    },
  } as unknown as SyncEngine;
  return { engine, records };
};

const chapterTime = (chapterId: number) =>
  (
    getTestDb().sqlite.executeSync(
      'SELECT timeSpent FROM Chapter WHERE id = ?',
      [chapterId],
    ).rows as { timeSpent: number }[]
  )[0].timeSpent;
const dayTime = (novelId: number) =>
  (
    getTestDb().sqlite.executeSync(
      'SELECT COALESCE(SUM(ms), 0) AS ms FROM ReadingDay WHERE novelId = ?',
      [novelId],
    ).rows as { ms: number }[]
  )[0].ms;

describe('sync: reading time', () => {
  let store: InstanceType<typeof AndroidStore>;
  let me: string;

  beforeEach(async () => {
    const testDb = setupTestDatabase();
    createSyncTables(testDb.sqlite);
    clearAllTables(testDb);
    for (const t of [
      'SyncMeta',
      'SyncDirty',
      'SyncOutbox',
      'SyncClock',
      'SyncRemoteTime',
      'SyncRemoteDay',
    ]) {
      testDb.sqlite.executeSync(`DELETE FROM ${t}`);
    }
    store = new AndroidStore();
    await store.setMeta('enabled', '1');
    me = await store.getDeviceId();
  });

  afterAll(() => {
    teardownTestDatabase();
  });

  const remoteChapter = (chapterPath: string): ChapterRecord => ({
    t: 'chapter',
    pluginId: 'test-plugin',
    novelPath: '/novel',
    chapterPath,
    m: { novelName: 'Novel', name: 'Chapter' },
    f: {},
  });

  it('sends only its own time, after adding another device’s', async () => {
    const testDb = getTestDb();
    const novelId = await insertTestNovel(testDb, {
      pluginId: 'test-plugin',
      path: '/novel',
    });
    const chapterId = await insertTestChapter(testDb, novelId, {
      path: '/novel/1',
    });

    await increaseTimeSpent(chapterId, 3 * MIN);
    const rec = remoteChapter('/novel/1');
    await store.applyChapter(rec, { 'time:pcother': 5 * MIN });
    expect(chapterTime(chapterId)).toBe(8 * MIN);

    const { engine, records } = fakeEngine();
    await store.drainDirty(engine);
    const chapter = records.find(r => r.t === 'chapter') as ChapterRecord;
    expect(chapter.f).toEqual({ [`time:${me}`]: 3 * MIN });
    const novel = records.find(r => r.t === 'novel') as NovelRecord;
    expect(novel.f).toEqual({ [`day:${me}:${today()}`]: 3 * MIN });
  });

  it('applies changes of another device’s total, up and down', async () => {
    const testDb = getTestDb();
    const novelId = await insertTestNovel(testDb, {
      pluginId: 'test-plugin',
      path: '/novel',
    });
    const chapterId = await insertTestChapter(testDb, novelId, {
      path: '/novel/1',
      timeSpent: 2 * MIN,
    });
    const rec = remoteChapter('/novel/1');
    await store.applyChapter(rec, { 'time:pcother': 5 * MIN });
    await store.applyChapter(rec, { 'time:pcother': 7 * MIN });
    expect(chapterTime(chapterId)).toBe(9 * MIN);
    await store.applyChapter(rec, { 'time:pcother': 6 * MIN });
    expect(chapterTime(chapterId)).toBe(8 * MIN);
    // Its own field coming back (e.g. a restored copy) is ignored.
    await store.applyChapter(rec, { [`time:${me}`]: 99 * MIN });
    expect(chapterTime(chapterId)).toBe(8 * MIN);

    const day = `day:pcother:${today()}`;
    const novel: NovelRecord = {
      t: 'novel',
      pluginId: 'test-plugin',
      novelPath: '/novel',
      m: { name: 'Novel' },
      f: {},
    };
    await store.applyNovel(novel, { [day]: 4 * MIN });
    await store.applyNovel(novel, { [day]: 3 * MIN });
    await store.applyNovel(novel, { [day]: 6 * MIN });
    expect(dayTime(novelId)).toBe(6 * MIN);
  });

  it('remote time does not count as a local change', async () => {
    const testDb = getTestDb();
    const novelId = await insertTestNovel(testDb, {
      pluginId: 'test-plugin',
      path: '/novel',
    });
    await insertTestChapter(testDb, novelId, { path: '/novel/1' });
    await store.applyChapter(remoteChapter('/novel/1'), {
      'time:pcother': 5 * MIN,
    });
    const dirty = testDb.sqlite.executeSync('SELECT * FROM SyncDirty').rows;
    expect(dirty).toHaveLength(0);
  });

  it('seeds this device’s existing time once', async () => {
    const testDb = getTestDb();
    const novelId = await insertTestNovel(testDb, {
      pluginId: 'test-plugin',
      path: '/novel',
    });
    await insertTestChapter(testDb, novelId, {
      path: '/novel/1',
      timeSpent: 4 * MIN,
    });
    await insertTestChapter(testDb, novelId, { path: '/novel/2' });
    testDb.sqlite.executeSync('INSERT INTO SyncCursor VALUES (?, ?)', [
      'pcother',
      7,
    ]);

    const { engine, records } = fakeEngine();
    await store.seedTime(engine, true);
    expect(records.filter(r => r.t === 'chapter')).toHaveLength(1);
    expect(await store.getCursor('pcother')).toBe(0);
    expect(await store.getMeta('timeSync')).toBe('1');
  });
});
