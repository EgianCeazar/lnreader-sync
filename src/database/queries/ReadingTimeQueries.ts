import { eq, gte, sql } from 'drizzle-orm';
import dayjs from 'dayjs';

import { dbManager } from '@database/db';
import { chapterSchema } from '@database/schema';
import { readingDaySchema } from '@database/readingDay';

/** A day counts towards the streak once this much was read on it. */
export const STREAK_MIN_MS = 60 * 1000;
/** Chapters needed before the time-left estimate is shown. */
export const ESTIMATE_MIN_CHAPTERS = 3;

export const dayKey = (d: dayjs.Dayjs) => d.format('YYYY-MM-DD');

export interface ReadingDayTotal {
  day: string;
  ms: number;
}

export interface ReadingTimeSummary {
  todayMs: number;
  last7Ms: number;
  last30Ms: number;
  /** Oldest first, one entry per day (zero-filled), ending today. */
  days: ReadingDayTotal[];
  streak: number;
  bestStreak: number;
  /** First day in the log, or null when nothing has been logged yet. */
  since: string | null;
}

/** Fills the gaps so there's one entry per day, oldest first. */
export const fillDays = (
  totals: ReadingDayTotal[],
  count: number,
  today = dayjs(),
): ReadingDayTotal[] => {
  const byDay = new Map(totals.map(t => [t.day, t.ms]));
  const out: ReadingDayTotal[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const day = dayKey(today.subtract(i, 'day'));
    out.push({ day, ms: byDay.get(day) ?? 0 });
  }
  return out;
};

/**
 * Consecutive days with reading, given the days that qualify (any order).
 * The current streak survives until the end of today: if nothing has been
 * read yet today, it counts back from yesterday.
 */
export const computeStreaks = (
  activeDays: string[],
  today = dayjs(),
): { streak: number; bestStreak: number } => {
  const set = new Set(activeDays);
  let cursor = set.has(dayKey(today)) ? today : today.subtract(1, 'day');
  let streak = 0;
  while (set.has(dayKey(cursor))) {
    streak++;
    cursor = cursor.subtract(1, 'day');
  }
  let bestStreak = 0;
  let run = 0;
  let prev: dayjs.Dayjs | null = null;
  for (const day of [...set].sort()) {
    const d = dayjs(day);
    run = prev && d.diff(prev, 'day') === 1 ? run + 1 : 1;
    bestStreak = Math.max(bestStreak, run);
    prev = d;
  }
  return { streak, bestStreak };
};

export const getReadingTimeSummary = async (
  today = dayjs(),
): Promise<ReadingTimeSummary> => {
  const from = dayKey(today.subtract(29, 'day'));
  const recent = await dbManager
    .select({
      day: readingDaySchema.day,
      ms: sql<number>`SUM(${readingDaySchema.ms})`,
    })
    .from(readingDaySchema)
    .where(gte(readingDaySchema.day, from))
    .groupBy(readingDaySchema.day)
    .all();
  const active = await dbManager
    .select({ day: readingDaySchema.day })
    .from(readingDaySchema)
    .groupBy(readingDaySchema.day)
    .having(sql`SUM(${readingDaySchema.ms}) >= ${STREAK_MIN_MS}`)
    .all();
  const first = await dbManager
    .select({ day: sql<string | null>`MIN(${readingDaySchema.day})` })
    .from(readingDaySchema)
    .get();

  const days = fillDays(recent, 30, today);
  const sum = (list: ReadingDayTotal[]) =>
    list.reduce((acc, d) => acc + d.ms, 0);
  return {
    todayMs: days[days.length - 1].ms,
    last7Ms: sum(days.slice(-7)),
    last30Ms: sum(days),
    days,
    ...computeStreaks(
      active.map(a => a.day),
      today,
    ),
    since: first?.day ?? null,
  };
};

/** Milliseconds read today, across all novels. */
export const getTodayReadingMs = async (today = dayjs()): Promise<number> => {
  const row = await dbManager
    .select({ ms: sql<number>`COALESCE(SUM(${readingDaySchema.ms}), 0)` })
    .from(readingDaySchema)
    .where(eq(readingDaySchema.day, dayKey(today)))
    .get();
  return row?.ms ?? 0;
};

export interface NovelReadingTime {
  totalMs: number;
  /** Estimated time to read the unread chapters, or null without enough data. */
  remainingMs: number | null;
}

export const getNovelReadingTime = async (
  novelId: number,
): Promise<NovelReadingTime> => {
  const row = await dbManager
    .select({
      totalMs: sql<number>`COALESCE(SUM(${chapterSchema.timeSpent}), 0)`,
      timedChapters: sql<number>`COALESCE(SUM(CASE WHEN ${chapterSchema.unread} = 0 AND ${chapterSchema.timeSpent} > 0 THEN 1 ELSE 0 END), 0)`,
      timedMs: sql<number>`COALESCE(SUM(CASE WHEN ${chapterSchema.unread} = 0 AND ${chapterSchema.timeSpent} > 0 THEN ${chapterSchema.timeSpent} ELSE 0 END), 0)`,
      unreadChapters: sql<number>`COALESCE(SUM(CASE WHEN ${chapterSchema.unread} = 1 THEN 1 ELSE 0 END), 0)`,
    })
    .from(chapterSchema)
    .where(eq(chapterSchema.novelId, novelId))
    .get();
  const totalMs = row?.totalMs ?? 0;
  const timed = row?.timedChapters ?? 0;
  const remainingMs =
    timed >= ESTIMATE_MIN_CHAPTERS
      ? Math.round(((row?.timedMs ?? 0) / timed) * (row?.unreadChapters ?? 0))
      : null;
  return { totalMs, remainingMs };
};
