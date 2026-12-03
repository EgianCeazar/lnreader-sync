import { getNextChapters } from '@database/queries/ChapterQueries';
import { ChapterInfo, NovelInfo } from '@database/types';
import {
  APP_SETTINGS,
  AppSettings,
  DEFAULT_DOWNLOAD_AHEAD_COUNT,
} from '@hooks/persisted/useSettings';
import { backgroundTasks } from '@services/backgroundTasks';
import { getMMKVObject } from '@utils/mmkv/mmkv';
import { getNetworkStateAsync, NetworkStateType } from 'expo-network';

const onUnmeteredNetwork = async () => {
  try {
    const { type } = await getNetworkStateAsync();
    return type === NetworkStateType.WIFI || type === NetworkStateType.ETHERNET;
  } catch {
    return false;
  }
};

/**
 * With "Download ahead while reading" on, makes sure the next few chapters
 * after `chapter` are downloaded or queued. Quiet: no toast.
 */
export const downloadAhead = async (
  novel: NovelInfo,
  chapter: ChapterInfo,
  excludedScanlators?: string[],
) => {
  const settings = getMMKVObject<AppSettings>(APP_SETTINGS);
  if (!settings?.downloadAhead || novel.isLocal) return;
  if ((settings.downloadAheadLibraryOnly ?? true) && !novel.inLibrary) return;
  if (chapter.position == null) return;
  if (
    (settings.downloadAheadWifiOnly ?? true) &&
    !(await onUnmeteredNetwork())
  ) {
    return;
  }

  const count = Math.min(
    50,
    Math.max(1, settings.downloadAheadCount ?? DEFAULT_DOWNLOAD_AHEAD_COUNT),
  );
  const next = await getNextChapters(
    novel.id,
    chapter.position,
    chapter.page ?? '1',
    count,
    {
      skipRead: settings.downloadAheadSkipRead ?? true,
      excludedScanlators,
    },
  );
  const queued = backgroundTasks.getDownloadIndex().chapterIds;
  const chapters = next.filter(c => !c.isDownloaded && !queued.has(c.id));
  if (!chapters.length) return;

  backgroundTasks.enqueueSilently({
    name: 'DOWNLOAD_CHAPTER',
    data: {
      novelName: novel.name,
      novelId: novel.id,
      pluginId: novel.pluginId,
      chapters: chapters.map(c => ({ chapterId: c.id, chapterName: c.name })),
    },
  });
};
