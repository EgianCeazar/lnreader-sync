import {
  integer,
  primaryKey,
  sqliteTable,
  text,
} from 'drizzle-orm/sqlite-core';

/**
 * Reading time per local day and novel, for the daily/weekly statistics.
 * Chapter.timeSpent only holds a running total, so it can't say when.
 *
 * LNReader Sync addition: created at startup (runDatabaseBootstrap) rather
 * than by a drizzle migration, and deliberately not exported from
 * schema/index.ts, so upstream migrations stay untouched.
 */
export const readingDaySchema = sqliteTable(
  'ReadingDay',
  {
    /** Local date, YYYY-MM-DD. */
    day: text('day').notNull(),
    novelId: integer('novelId').notNull(),
    /** Milliseconds read that day. */
    ms: integer('ms').notNull().default(0),
  },
  table => [primaryKey({ columns: [table.day, table.novelId] })],
);

export const READING_DAY_TABLE = `CREATE TABLE IF NOT EXISTS ReadingDay (
  day TEXT NOT NULL,
  novelId INTEGER NOT NULL,
  ms INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, novelId)
)`;

export const createReadingDayTable = (executor: {
  executeSync: (sql: string) => unknown;
}) => executor.executeSync(READING_DAY_TABLE);
