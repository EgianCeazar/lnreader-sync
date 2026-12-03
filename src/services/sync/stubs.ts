// Novels created by sync (read on the PC, unknown on this phone) start as
// placeholder rows with only the chapters that have reading state. The novel
// screen calls fillSyncStub() so the first open downloads the full novel.
import { db, dbManager } from '@database/db';
import { updateNovelInfo } from '@database/queries/NovelQueries';
import { insertChapters } from '@database/queries/ChapterQueries';
import { fetchNovel } from '@services/plugin/fetch';
import type { NovelInfo } from '@database/types';

export async function isSyncStub(novelId: number): Promise<boolean> {
  try {
    const r = await db.execute(
      'SELECT 1 AS x FROM SyncStub WHERE novelId = ?',
      [novelId],
    );
    return !!r.rows?.length;
  } catch {
    return false;
  }
}

/** If the novel is a sync placeholder, fetches it from its source once. */
export async function fillSyncStub(novel: NovelInfo): Promise<void> {
  if (!(await isSyncStub(novel.id))) return;
  const source = await fetchNovel(novel.pluginId, novel.path);
  await updateNovelInfo({
    ...novel,
    name: source.name || novel.name,
    cover: source.cover ?? novel.cover,
    summary: source.summary ?? null,
    author: source.author ?? null,
    artist: source.artist ?? null,
    genres: source.genres ?? null,
    status: source.status ?? null,
  });
  // Upserts by path: reading state of synced chapters is kept.
  await insertChapters(novel.id, source.chapters);
  await dbManager.writeRaw(async tx => {
    if (source.totalPages) {
      await tx.execute('UPDATE Novel SET totalPages = ? WHERE id = ?', [
        source.totalPages,
        novel.id,
      ]);
    }
    await tx.execute('DELETE FROM SyncStub WHERE novelId = ?', [novel.id]);
  });
}
