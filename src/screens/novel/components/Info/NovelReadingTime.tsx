import { memo, useCallback, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';

import { getString } from '@i18n/translations';
import {
  getNovelReadingTime,
  type NovelReadingTime as ReadingTime,
} from '@database/queries/ReadingTimeQueries';
import { formatTimeShort } from '@screens/StatsScreen/utils';
import type { ThemeColors } from '@theme/types';

/** Shown once at least this much has been read. */
const MIN_SHOWN_MS = 60 * 1000;

/** "Read for 3h 12m · about 5h left", under the chapter count. */
const NovelReadingTime = ({
  novelId,
  theme,
}: {
  novelId: number | 'NO_ID';
  theme: ThemeColors;
}) => {
  const [time, setTime] = useState<ReadingTime>();

  // Refreshed when coming back from the reader.
  useFocusEffect(
    useCallback(() => {
      if (novelId === 'NO_ID') {
        return;
      }
      let cancelled = false;
      getNovelReadingTime(novelId)
        .then(t => {
          if (!cancelled) {
            setTime(t);
          }
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }, [novelId]),
  );

  if (!time || time.totalMs < MIN_SHOWN_MS) {
    return null;
  }
  const read = getString('novelScreen.timeRead', {
    time: formatTimeShort(time.totalMs),
  });
  const left =
    time.remainingMs !== null && time.remainingMs > 0
      ? getString('novelScreen.timeLeft', {
          time: formatTimeShort(time.remainingMs),
        })
      : null;
  return (
    <Text style={[styles.text, { color: theme.onSurfaceVariant }]}>
      {left ? `${read} · ${left}` : read}
    </Text>
  );
};

export default memo(NovelReadingTime);

const styles = StyleSheet.create({
  text: {
    fontSize: 12,
    marginTop: 2,
    paddingHorizontal: 16,
  },
});
