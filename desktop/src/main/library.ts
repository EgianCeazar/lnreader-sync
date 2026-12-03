// Novel and chapter operations that need both the database and a plugin.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { load } from 'cheerio';
import type { ChapterContent, Novel } from '@shared/types';
import type { Db } from './db';
import type { PluginManager, SourceChapter } from './plugins/manager';

export class Library {
  constructor(
    private db: Db,
    private plugins: PluginManager,
    /** Same layout as LNReader: <novelsDir>/<pluginId>/<novelId>/<chapterId>/index.html */
    private novelsDir: string,
  ) {}

  novelDir(pluginId: string, novelId: number) {
    return join(this.novelsDir, pluginId, String(novelId));
  }
  private chapterFile(pluginId: string, novelId: number, chapterId: number) {
    return join(
      this.novelDir(pluginId, novelId),
      String(chapterId),
      'index.html',
    );
  }

  /** Opens a novel from a source listing; fetches it the first time. */
  async openNovel(pluginId: string, path: string): Promise<Novel> {
    const existing = this.db.findNovel(pluginId, path);
    if (existing && this.db.getChapters(existing.id).length > 0)
      return existing;
    return this.fetchNovel(pluginId, path);
  }

  async refreshNovel(id: number): Promise<Novel> {
    return (await this.updateNovel(id)).novel;
  }

  /** Re-fetches a novel; returns the ids of chapters that are new. */
  async updateNovel(
    id: number,
  ): Promise<{ novel: Novel; newChapterIds: number[] }> {
    const novel = this.db.getNovel(id);
    if (!novel) throw new Error('Novel not found');
    const stamp = new Date().toISOString();
    const updated = await this.fetchNovel(novel.pluginId, novel.path, stamp);
    const newChapterIds = this.db.chapterIdsUpdatedAt(id, stamp);
    if (newChapterIds.length) this.db.setNovelUpdated(id, stamp);
    return { novel: updated, newChapterIds };
  }

  /** Removes every downloaded chapter of a novel from disk. */
  deleteNovelFiles(pluginId: string, novelId: number) {
    rmSync(this.novelDir(pluginId, novelId), { recursive: true, force: true });
  }

  /**
   * Fetches a novel and merges its chapters. With `updateStamp`, chapters
   * that weren't known before are stamped as updates (Updates screen) -
   * unless this is the first fetch.
   */
  private async fetchNovel(
    pluginId: string,
    path: string,
    updateStamp?: string,
  ): Promise<Novel> {
    const known = this.db.findNovel(pluginId, path);
    const hadChapters = !!known && this.db.getChapters(known.id).length > 0;
    const plugin = await this.plugins.get(pluginId);
    const source = await plugin.parseNovel(path);
    let chapters: SourceChapter[] = source.chapters ?? [];
    const totalPages = source.totalPages ?? 0;

    // Paged sources: fetch the remaining pages a few at a time.
    if (totalPages > 1 && plugin.parsePage) {
      chapters = chapters.map(c => ({ ...c, page: c.page ?? '1' }));
      const pages = Array.from({ length: totalPages }, (_, i) =>
        String(i + 1),
      ).filter(p => !chapters.some(c => c.page === p));
      for (let i = 0; i < pages.length; i += 3) {
        const batch = await Promise.all(
          pages.slice(i, i + 3).map(async page => {
            const res = await plugin.parsePage!(path, page);
            return res.chapters.map(c => ({ ...c, page }));
          }),
        );
        chapters.push(...batch.flat());
      }
    }

    return this.db.transaction(() => {
      const id = this.db.upsertNovel({
        pluginId,
        path,
        name: source.name,
        cover: source.cover,
        summary: source.summary,
        author: source.author,
        artist: source.artist,
        status: source.status,
        genres: source.genres,
        totalPages,
      });
      // Position counts within a page, like LNReader.
      const perPage = new Map<string, number>();
      this.db.mergeChapters(
        id,
        chapters.map(c => {
          const page = c.page ?? '1';
          const position = perPage.get(page) ?? 0;
          perPage.set(page, position + 1);
          return {
            path: c.path,
            name: c.name,
            releaseTime: c.releaseTime,
            chapterNumber: c.chapterNumber,
            page,
            position,
            scanlator: Array.isArray(c.scanlator)
              ? c.scanlator.join(', ')
              : c.scanlator,
            updatedTime: hadChapters ? updateStamp ?? null : null,
          };
        }),
      );
      return this.db.getNovel(id)!;
    });
  }

  /** Returns chapter HTML from the download cache, or fetches and caches it. */
  async getChapterContent(chapterId: number): Promise<ChapterContent> {
    const chapter = this.db.getChapter(chapterId);
    if (!chapter) throw new Error('Chapter not found');
    const novel = this.db.getNovel(chapter.novelId)!;
    const file = this.chapterFile(novel.pluginId, novel.id, chapter.id);
    let html: string;
    if (existsSync(file)) {
      // Saved before <style> was stripped on download (v0.2.1 and older).
      html = readFileSync(file, 'utf8').replace(
        /<style[\s\S]*?<\/style\s*>/gi,
        '',
      );
    } else {
      html = await this.download(novel, chapter.id, chapter.path);
    }
    const { prevId, nextId } = this.db.getAdjacentChapterIds(chapter);
    return {
      chapter: this.db.getChapter(chapterId)!,
      html,
      prevId,
      nextId,
      customCSS: this.plugins.getCustomCSS(novel.pluginId),
    };
  }

  async downloadChapters(ids: number[]) {
    let ok = 0;
    let failed = 0;
    for (const id of ids) {
      const chapter = this.db.getChapter(id);
      if (!chapter) continue;
      const novel = this.db.getNovel(chapter.novelId)!;
      if (existsSync(this.chapterFile(novel.pluginId, novel.id, id))) {
        ok++;
        continue;
      }
      try {
        await this.download(novel, id, chapter.path);
        ok++;
      } catch {
        failed++;
      }
    }
    return { ok, failed };
  }

  deleteDownload(chapterId: number) {
    const chapter = this.db.getChapter(chapterId);
    if (!chapter) return;
    const novel = this.db.getNovel(chapter.novelId)!;
    rmSync(join(this.novelDir(novel.pluginId, novel.id), String(chapterId)), {
      recursive: true,
      force: true,
    });
    this.db.setDownloaded(chapterId, false);
  }

  private async download(
    novel: Novel,
    chapterId: number,
    path: string,
  ): Promise<string> {
    const plugin = await this.plugins.get(novel.pluginId);
    const raw = await plugin.parseChapter(path);
    if (!raw || !raw.trim())
      throw new Error('The source returned an empty chapter.');
    const base = await this.plugins.resolveUrl(novel.pluginId, path, false);
    const html = sanitizeChapter(raw, base, novel.pluginId);
    const file = this.chapterFile(novel.pluginId, novel.id, chapterId);
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, html);
    this.db.setDownloaded(chapterId, true);
    return html;
  }
}

/** Image URL served by the app's lnimg: protocol, with the plugin's headers. */
export const proxiedImage = (url: string, pluginId: string) =>
  `lnimg://img/?p=${encodeURIComponent(pluginId)}&u=${encodeURIComponent(url)}`;

/**
 * Chapter HTML comes from third-party sites: remove anything executable and
 * route images through the app so the source's headers are sent.
 */
export function sanitizeChapter(
  html: string,
  baseUrl: string,
  pluginId: string,
): string {
  const $ = load(html, null, false);
  // <style> blocks would restyle the whole app window, not just the chapter.
  $(
    'script, style, iframe, object, embed, link, meta, base, form, noscript',
  ).remove();
  $('*').each((_, el) => {
    if (el.type !== 'tag') return;
    for (const attr of Object.keys(el.attribs)) {
      const value = el.attribs[attr] ?? '';
      if (/^on/i.test(attr) || /^\s*javascript:/i.test(value))
        $(el).removeAttr(attr);
    }
  });
  $('img').each((_, el) => {
    const img = $(el);
    const src =
      img.attr('src') || img.attr('data-src') || img.attr('data-lazy-src');
    if (!src) return;
    try {
      const abs = new URL(src, baseUrl).toString();
      img.attr(
        'src',
        abs.startsWith('data:') ? abs : proxiedImage(abs, pluginId),
      );
      img.removeAttr('srcset');
    } catch {
      img.remove();
    }
  });
  $('a[href]').each((_, el) => {
    try {
      $(el).attr('href', new URL($(el).attr('href')!, baseUrl).toString());
    } catch {
      $(el).removeAttr('href');
    }
  });
  return $.html();
}
