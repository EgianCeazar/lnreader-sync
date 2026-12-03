// Error log in <data folder>/logs/main.log, so problems can be reported.
// Keeps one previous file (main.old.log) once the log passes 1 MB.
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  renameSync,
  statSync,
} from 'node:fs';
import { join } from 'node:path';
import { format } from 'node:util';

const MAX_BYTES = 1024 * 1024;
let file = '';

function write(level: string, args: unknown[]) {
  if (!file) return;
  try {
    if (existsSync(file) && statSync(file).size > MAX_BYTES)
      renameSync(file, file.replace(/\.log$/, '.old.log'));
    appendFileSync(
      file,
      `${new Date().toISOString()} ${level} ${format(...args)}\n`,
    );
  } catch {
    // Logging must never break the app.
  }
}

export const logError = (...args: unknown[]) => write('ERROR', args);
export const logInfo = (...args: unknown[]) => write('INFO ', args);

export function logDir(dataDir: string) {
  return join(dataDir, 'logs');
}

/** Starts logging: console.error/warn and uncaught errors go to the file. */
export function initLog(dataDir: string, version: string) {
  const dir = logDir(dataDir);
  mkdirSync(dir, { recursive: true });
  file = join(dir, 'main.log');
  logInfo(`LNReader Desktop ${version} started`);
  for (const level of ['error', 'warn'] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      write(level.toUpperCase().padEnd(5), args);
      original(...args);
    };
  }
  process.on('uncaughtException', e => logError('uncaught', e));
  process.on('unhandledRejection', e => logError('unhandled rejection', e));
}
