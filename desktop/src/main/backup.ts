// Reads and writes LNReader backup files (format version 2, the .zip made by
// Settings > Backup in the Android app).
//
// Layout of the zip:
//   Version.json             { appVersion, formatVersion: 2, sections }
//   Category.json            [{ id, name, sort, novelIds }]
//   Setting.json             app settings (MMKV dump); ignored here
//   Plugins.json             installed plugin list
//   NovelAndChapters/<id>.json  novel row + { chapters: [...] }
//   Covers/<id>              locally stored cover images
//   plugins.zip              plugin code, when sections.plugins
//   novel-files.zip          downloaded chapters, when sections.downloadedFiles
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import type { ImportResult, PluginItem } from '@shared/types';
import { DEFAULT_CATEGORY_ID, type Db } from './db';
import type { Library } from './library';
import type { PluginManager } from './plugins/manager';
import { toAndroidLocal, toIso } from './time';

const INSTALLED_PLUGINS_KEY = 'INSTALL_PLUGINS';
const LOCAL_CATEGORY_ID = 2;
const EMPTY_SECTION_MARKER = '.lnreader-empty-section';

type Json = Record<string, any>;

/** Reading time in a backup, converted to the PC's seconds. */
export function backupTimeToSeconds(value: unknown, inMs: boolean): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return Math.max(0, Math.round(inMs ? n / 1000 : n));
}

const SKIP_ON_IMPORT = new Set([
  'plugins.zip',
  'novel-files.zip',
  'download.zip',
]);

export async function importBackup(
  file: string,
  db: Db,
  library: Library,
  plugins: PluginManager,
): Promise<ImportResult> {
  let entries = unzipSync(readFileSync(file), {
    filter: f => !SKIP_ON_IMPORT.has(f.name),
  });
  // Format 1 backups wrapped everything in data.zip.
  if (!entries['Version.json'] && entries['data.zip']) {
    entries = unzipSync(entries['data.zip']);
  }
  const readJson = (name: string): any =>
    entries[name] ? JSON.parse(strFromU8(entries[name])) : undefined;

  const manifest = readJson('Version.json');
  // Phone backups store ms; PC backups before 0.2.4 stored seconds.
  const timeInMs =
    !String(manifest?.appVersion ?? '').startsWith('desktop-') ||
    manifest?.timeSpentUnit === 'ms';
  if (manifest && manifest.formatVersion > 2) {
    throw new Error(
      `This backup uses format ${manifest.formatVersion}; this app understands up to 2.`,
    );
  }

  const result: ImportResult = {
    novels: 0,
    chapters: 0,
    categories: 0,
    failedNovels: 0,
    pluginsInstalled: 0,
    pluginsFailed: [],
  };

  // ---- novels and chapters ----
  const novelIdMap = new Map<number, number>();
  const novelFiles = Object.keys(entries).filter(n =>
    /^NovelAndChapters\/[^/]+\.json$/.test(n),
  );
  for (const name of novelFiles) {
    try {
      const backup = JSON.parse(strFromU8(entries[name])) as Json;
      if (
        typeof backup.pluginId !== 'string' ||
        typeof backup.path !== 'string' ||
        !Array.isArray(backup.chapters)
      ) {
        throw new Error('Invalid novel file');
      }
      db.transaction(() => {
        const hasStoredCover = backup.cover && !/^https?:/.test(backup.cover);
        const id = db.upsertNovel({
          pluginId: backup.pluginId,
          path: backup.path,
          name: backup.name,
          cover: hasStoredCover ? undefined : backup.cover,
          summary: backup.summary,
          author: backup.author,
          artist: backup.artist,
          status: backup.status,
          genres: backup.genres,
          totalPages: backup.totalPages,
          inLibrary: backup.inLibrary ?? true,
        });
        if (hasStoredCover) {
          const cover = entries[`Covers/${backup.id}`];
          if (cover) {
            const dir = library.novelDir(backup.pluginId, id);
            mkdirSync(dir, { recursive: true });
            const coverFile = join(dir, 'cover.png');
            writeFileSync(coverFile, cover);
            db.upsertNovel({
              pluginId: backup.pluginId,
              path: backup.path,
              name: backup.name,
              cover: pathToFileURL(coverFile).toString(),
            });
          }
        }
        db.mergeChapters(
          id,
          (backup.chapters as Json[]).map(c => ({
            path: c.path,
            name: c.name,
            releaseTime: c.releaseTime,
            chapterNumber: c.chapterNumber,
            page: c.page ?? '1',
            position: c.position,
            scanlator: c.scanlator,
            bookmark: !!c.bookmark,
            unread: c.unread === undefined ? true : !!c.unread,
            readTime: toIso(c.readTime),
            progress: c.progress,
            timeSpent: backupTimeToSeconds(c.timeSpent, timeInMs),
            updatedTime: c.updatedTime,
          })),
        );
        novelIdMap.set(backup.id, id);
        result.novels++;
        result.chapters += backup.chapters.length;
      });
    } catch (e) {
      console.error('Failed to import', name, e);
      result.failedNovels++;
    }
  }

  // ---- categories ----
  const categories: Json[] = readJson('Category.json') ?? [];
  for (const cat of categories) {
    if (cat.id === LOCAL_CATEGORY_ID) continue;
    const id =
      cat.id === DEFAULT_CATEGORY_ID
        ? DEFAULT_CATEGORY_ID
        : db.ensureCategory(cat.name, cat.sort);
    for (const backupNovelId of cat.novelIds ?? []) {
      const novelId = novelIdMap.get(backupNovelId);
      if (novelId) db.addNovelToCategory(novelId, id);
    }
    result.categories++;
  }
  // Novels in the library always belong to at least one category.
  for (const novelId of novelIdMap.values()) {
    const novel = db.getNovel(novelId);
    if (novel?.inLibrary) db.setInLibrary(novelId, true);
  }

  // ---- plugins: install what the phone had ----
  let pluginList: PluginItem[] = readJson('Plugins.json') ?? [];
  if (!pluginList.length) {
    const settings = readJson('Setting.json');
    const raw = settings?.[INSTALLED_PLUGINS_KEY];
    if (raw) pluginList = typeof raw === 'string' ? JSON.parse(raw) : raw;
  }
  const neededIds = new Set(db.getAllNovels().map(n => n.pluginId));
  for (const item of pluginList) {
    if (plugins.isInstalled(item.id) || !item.url) continue;
    try {
      await plugins.install(item);
      result.pluginsInstalled++;
    } catch {
      if (neededIds.has(item.id))
        result.pluginsFailed.push(item.name || item.id);
    }
  }
  return result;
}

/**
 * Writes a backup the Android app can restore. Note: restoring on Android
 * replaces the chapter list of every novel in the backup, so import the
 * phone's latest backup here first, then export.
 */
export function exportBackup(
  file: string,
  db: Db,
  plugins: PluginManager,
  pluginsDir: string,
  appVersion: string,
) {
  const zip: Zippable = {};
  const json = (v: unknown) => strToU8(JSON.stringify(v));

  zip['Version.json'] = json({
    appVersion: `desktop-${appVersion}`,
    formatVersion: 2,
    // Chapter.timeSpent below is in ms, as on the phone. PC backups before
    // 0.2.4 lack this and stored seconds.
    timeSpentUnit: 'ms',
    sections: {
      library: true,
      settings: false,
      plugins: true,
      downloadedFiles: false,
    },
  });

  const boolCols = ['inLibrary', 'isLocal'];
  const chapterBoolCols = ['bookmark', 'unread', 'isDownloaded'];
  const novels = db.getNovelRowsForBackup();
  const novelFolder: Zippable = {};
  const covers: Zippable = {};
  for (const row of novels) {
    const novel: Json = { ...row };
    for (const c of boolCols) novel[c] = novel[c] === 1;
    if (typeof novel.cover === 'string' && novel.cover.startsWith('file:')) {
      try {
        covers[String(novel.id)] = readFileSync(fileURLToPath(novel.cover));
        novel.cover = `/Novels/${novel.pluginId}/${novel.id}/cover.png`;
      } catch {
        novel.cover = null;
      }
    }
    const chapters = db.getChapterRowsForBackup(novel.id).map(r => {
      const ch: Json = { ...r };
      for (const c of chapterBoolCols) ch[c] = ch[c] === 1;
      ch.isDownloaded = false;
      ch.readTime = toAndroidLocal(ch.readTime as string | null);
      ch.timeSpent = ((ch.timeSpent as number | null) ?? 0) * 1000;
      return ch;
    });
    novelFolder[`${novel.id}.json`] = json({ chapters, ...novel });
  }
  zip['NovelAndChapters'] = novelFolder;
  zip['Covers'] = covers;

  const categoryLinks = db.getAllNovelCategories();
  const exportedIds = new Set(novels.map(n => n.id as number));
  zip['Category.json'] = json(
    [
      ...db.getCategories(),
      { id: LOCAL_CATEGORY_ID, name: 'Local', sort: 2 },
    ].map(c => ({
      ...c,
      novelIds: categoryLinks
        .filter(l => l.categoryId === c.id && exportedIds.has(l.novelId))
        .map(l => l.novelId),
    })),
  );

  const installed = plugins.getInstalled();
  zip['Plugins.json'] = json(installed);

  // plugins.zip: <pluginId>/index.js (+ custom.js / custom.css)
  const pluginFiles: Zippable = {};
  for (const p of installed) {
    const dir = join(pluginsDir, p.id);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) {
      const full = join(dir, f);
      if (statSync(full).isFile()) {
        pluginFiles[relative(pluginsDir, full).replace(/\\/g, '/')] =
          readFileSync(full);
      }
    }
  }
  if (!Object.keys(pluginFiles).length)
    pluginFiles[EMPTY_SECTION_MARKER] = new Uint8Array();
  zip['plugins.zip'] = zipSync(pluginFiles);

  writeFileSync(file, zipSync(zip, { level: 6 }));
  return file;
}
