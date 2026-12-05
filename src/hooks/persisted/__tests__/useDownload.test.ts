import { renderHook } from '@testing-library/react-native';

import { backgroundTasks } from '@services/backgroundTasks';
import { showToast } from '@utils/showToast';
import type { NovelInfo } from '@database/types';
import useDownload from '../useDownload';

jest.mock('@services/backgroundTasks', () => ({
  backgroundTasks: {
    enqueue: jest.fn(),
    resumeDownloadsCovering: jest.fn(),
  },
}));

jest.mock('../useBackgroundTasks', () => ({
  useDownloadIndex: () => ({ chapterIds: new Set(), novelIds: new Set() }),
}));

jest.mock('@i18n/translations', () => ({
  getString: (key: string, values?: { novel?: string }) =>
    `${key}: ${values?.novel}`,
}));

jest.mock('@utils/showToast', () => ({ showToast: jest.fn() }));

const novel = { id: 42, name: 'Example Novel', pluginId: 'source-a' };
const chapters = [
  { id: 3, name: 'Chapter 3' },
  { id: 4, name: 'Chapter 4' },
];
const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe('useDownload', () => {
  beforeEach(() => jest.clearAllMocks());

  it('resumes a paused download of the same chapters and says so', async () => {
    jest
      .mocked(backgroundTasks.resumeDownloadsCovering)
      .mockResolvedValue([{ id: 'paused-task' }] as never);
    const { result } = renderHook(() => useDownload());

    result.current.downloadChapters(novel as NovelInfo, chapters);
    await settle();

    expect(backgroundTasks.resumeDownloadsCovering).toHaveBeenCalledWith([
      3, 4,
    ]);
    expect(showToast).toHaveBeenCalledWith(
      'downloadScreen.downloadResumed: Example Novel',
    );
    // Still queued: the queue drops chapters the resumed task will fetch.
    expect(backgroundTasks.enqueue).toHaveBeenCalledTimes(1);
  });

  it('just queues when nothing is paused', async () => {
    jest.mocked(backgroundTasks.resumeDownloadsCovering).mockResolvedValue([]);
    const { result } = renderHook(() => useDownload());

    result.current.downloadChapters(novel as NovelInfo, chapters);
    await settle();

    expect(showToast).not.toHaveBeenCalled();
    expect(backgroundTasks.enqueue).toHaveBeenCalledWith({
      name: 'DOWNLOAD_CHAPTER',
      data: {
        novelName: 'Example Novel',
        novelId: 42,
        pluginId: 'source-a',
        chapters: [
          { chapterId: 3, chapterName: 'Chapter 3' },
          { chapterId: 4, chapterName: 'Chapter 4' },
        ],
      },
    });
  });
});
