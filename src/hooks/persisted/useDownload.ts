import { ChapterInfo, NovelInfo } from '@database/types';
import { getString } from '@i18n/translations';
import { backgroundTasks } from '@services/backgroundTasks';
import { showToast } from '@utils/showToast';
import { useDownloadIndex } from './useBackgroundTasks';

export const DOWNLOAD_QUEUE = 'DOWNLOAD';
export const CHAPTER_DOWNLOADING = 'CHAPTER_DOWNLOADING';

/**
 * Queues chapters for download. A paused download of the same chapters is
 * resumed instead of queued again, so the novel keeps one row in Downloads;
 * only chapters no download has left to fetch start a new task.
 */
const queueDownload = async (
  novel: NovelInfo,
  chapters: Pick<ChapterInfo, 'id' | 'name'>[],
) => {
  const resumed = await backgroundTasks
    .resumeDownloadsCovering(chapters.map(chapter => chapter.id))
    .catch(() => []);
  if (resumed.length) {
    showToast(
      getString('downloadScreen.downloadResumed', { novel: novel.name }),
    );
  }
  backgroundTasks.enqueue({
    name: 'DOWNLOAD_CHAPTER',
    data: {
      novelName: novel.name,
      novelId: novel.id,
      pluginId: novel.pluginId,
      chapters: chapters.map(chapter => ({
        chapterId: chapter.id,
        chapterName: chapter.name,
      })),
    },
  });
};

export default function useDownload() {
  const { chapterIds: downloadingChapterIds, novelIds: downloadingNovelIds } =
    useDownloadIndex();

  const downloadChapter = (novel: NovelInfo, chapter: ChapterInfo) =>
    void queueDownload(novel, [chapter]);
  const downloadChapters = (
    novel: NovelInfo,
    chapters: Pick<ChapterInfo, 'id' | 'name'>[],
  ) => void queueDownload(novel, chapters);
  const resumeDownload = () => backgroundTasks.resumeAll();

  const pauseDownload = () => backgroundTasks.pauseAll();

  const cancelDownload = () => backgroundTasks.cancelByType('DOWNLOAD_CHAPTER');

  return {
    downloadingChapterIds,
    downloadingNovelIds,
    resumeDownload,
    downloadChapter,
    downloadChapters,
    pauseDownload,
    cancelDownload,
    enqueueTasks: backgroundTasks.enqueue,
  };
}
