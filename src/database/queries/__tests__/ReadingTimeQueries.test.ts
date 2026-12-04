/**
 * Tests for the per-day reading log and the reading time queries.
 */

import './mockDb';
import dayjs from 'dayjs';
import { setupTestDatabase, getTestDb, teardownTestDatabase } from './setup';
import { clearAllTables, insertTestChapter, insertTestNovel } from './testData';

import { increaseTimeSpent } from '../ChapterQueries';
import {
  computeStreaks,
  dayKey,
  fillDays,
  getNovelReadingTime,
  getReadingTimeSummary,
  getTodayReadingMs,
} from '../ReadingTimeQueries';

const MIN = 60 * 1000;

const logDay = (day: string, novelId: number, ms: number) =>
  getTestDb().sqlite.executeSync(
    `INSERT INTO ReadingDay (day, novelId, ms) VALUES ('${day}', ${novelId}, ${ms})`,
  );

describe('ReadingTimeQueries', () => {
  beforeEach(() => {
    const testDb = setupTestDatabase();
    clearAllTables(testDb);
  });

  afterAll(() => {
    teardownTestDatabase();
  });

  describe('increaseTimeSpent', () => {
    it('adds the time to today in the per-day log', async () => {
      const testDb = getTestDb();
      const novelId = await insertTestNovel(testDb, { inLibrary: true });
      const a = await insertTestChapter(testDb, novelId);
      const b = await insertTestChapter(testDb, novelId);

      await increaseTimeSpent(a, 1000);
      await increaseTimeSpent(b, 2500);

      expect(await getTodayReadingMs()).toBe(3500);
      const rows = testDb.sqlite.executeSync('SELECT * FROM ReadingDay')
        .rows as { day: string; novelId: number; ms: number }[];
      expect(rows).toHaveLength(1);
      expect(rows[0].novelId).toBe(novelId);
    });

    it('keeps novels apart', async () => {
      const testDb = getTestDb();
      const n1 = await insertTestNovel(testDb, { inLibrary: true });
      const n2 = await insertTestNovel(testDb, { inLibrary: true });
      await increaseTimeSpent(await insertTestChapter(testDb, n1), 1000);
      await increaseTimeSpent(await insertTestChapter(testDb, n2), 4000);

      const rows = testDb.sqlite.executeSync(
        'SELECT novelId, ms FROM ReadingDay ORDER BY ms',
      ).rows as { novelId: number; ms: number }[];
      expect(rows.map(r => [r.novelId, r.ms])).toEqual([
        [n1, 1000],
        [n2, 4000],
      ]);
    });
  });

  describe('getReadingTimeSummary', () => {
    it('sums today, last 7 and last 30 days and fills the series', async () => {
      const today = dayjs('2026-12-03');
      logDay('2026-12-03', 1, 10 * MIN);
      logDay('2026-12-03', 2, 5 * MIN);
      logDay('2026-11-30', 1, 20 * MIN);
      logDay('2026-11-20', 1, 30 * MIN);
      logDay('2026-10-01', 1, 99 * MIN); // outside the 30 days

      const s = await getReadingTimeSummary(today);

      expect(s.todayMs).toBe(15 * MIN);
      expect(s.last7Ms).toBe(35 * MIN);
      expect(s.last30Ms).toBe(65 * MIN);
      expect(s.days).toHaveLength(30);
      expect(s.days[29]).toEqual({ day: '2026-12-03', ms: 15 * MIN });
      expect(s.days[0].day).toBe('2026-11-04');
      expect(s.since).toBe('2026-10-01');
    });

    it('is empty without any log', async () => {
      const s = await getReadingTimeSummary(dayjs('2026-12-03'));
      expect(s.todayMs).toBe(0);
      expect(s.streak).toBe(0);
      expect(s.since).toBeNull();
    });

    it('only counts days with at least a minute towards the streak', async () => {
      logDay('2026-12-03', 1, 2 * MIN);
      logDay('2026-12-02', 1, 30 * 1000);
      logDay('2026-12-02', 2, 40 * 1000); // 70 s across novels: counts
      logDay('2026-12-01', 1, 10 * 1000); // too short: breaks the streak
      logDay('2026-11-30', 1, 5 * MIN);

      const s = await getReadingTimeSummary(dayjs('2026-12-03'));
      expect(s.streak).toBe(2);
    });
  });

  describe('computeStreaks', () => {
    const today = dayjs('2026-12-03');

    it('counts back from today', () => {
      expect(
        computeStreaks(['2026-12-03', '2026-12-02', '2026-12-01'], today),
      ).toEqual({ streak: 3, bestStreak: 3 });
    });

    it('keeps the streak alive until today is over', () => {
      expect(computeStreaks(['2026-12-02', '2026-12-01'], today).streak).toBe(
        2,
      );
    });

    it('drops the streak after a missed day', () => {
      expect(computeStreaks(['2026-12-01'], today).streak).toBe(0);
    });

    it('finds the best run across month ends', () => {
      expect(
        computeStreaks(
          [
            '2026-10-30',
            '2026-10-31',
            '2026-11-01',
            '2026-11-02',
            '2026-12-03',
          ],
          today,
        ),
      ).toEqual({ streak: 1, bestStreak: 4 });
    });
  });

  describe('fillDays', () => {
    it('returns one entry per day ending today', () => {
      const days = fillDays(
        [{ day: '2026-12-02', ms: 5 }],
        3,
        dayjs('2026-12-03'),
      );
      expect(days).toEqual([
        { day: '2026-12-01', ms: 0 },
        { day: '2026-12-02', ms: 5 },
        { day: '2026-12-03', ms: 0 },
      ]);
      expect(dayKey(dayjs('2026-01-05'))).toBe('2026-01-05');
    });
  });

  describe('getNovelReadingTime', () => {
    it('totals the time and estimates the rest from read chapters', async () => {
      const testDb = getTestDb();
      const novelId = await insertTestNovel(testDb, { inLibrary: true });
      for (const ms of [10 * MIN, 20 * MIN, 30 * MIN]) {
        await insertTestChapter(testDb, novelId, {
          unread: false,
          timeSpent: ms,
        });
      }
      // Read without timing (e.g. marked read): not part of the average.
      await insertTestChapter(testDb, novelId, { unread: false });
      // Started but unread: counts in the total and as unread.
      await insertTestChapter(testDb, novelId, { timeSpent: 5 * MIN });
      await insertTestChapter(testDb, novelId);

      const t = await getNovelReadingTime(novelId);
      expect(t.totalMs).toBe(65 * MIN);
      expect(t.remainingMs).toBe(2 * 20 * MIN);
    });

    it('gives no estimate from fewer than 3 timed chapters', async () => {
      const testDb = getTestDb();
      const novelId = await insertTestNovel(testDb, { inLibrary: true });
      await insertTestChapter(testDb, novelId, {
        unread: false,
        timeSpent: 10 * MIN,
      });
      await insertTestChapter(testDb, novelId);

      const t = await getNovelReadingTime(novelId);
      expect(t.totalMs).toBe(10 * MIN);
      expect(t.remainingMs).toBeNull();
    });
  });
});
