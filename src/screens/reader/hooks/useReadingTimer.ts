import { RefObject, useEffect } from 'react';
import WebView from 'react-native-webview';

import { getString } from '@i18n/translations';
import { getTodayReadingMs } from '@database/queries/ReadingTimeQueries';
import { formatTimeShort } from '@screens/StatsScreen/utils';

const REFRESH_MS = 15 * 1000;

/**
 * Shows this session's reading time and today's total in the reader footer
 * (next to the clock). Today's total is read once when the reader opens;
 * everything after that comes from the session counter.
 */
export default function useReadingTimer(
  webViewRef: RefObject<WebView<object> | null>,
  getSessionMs: () => number,
  enabled: boolean,
) {
  useEffect(() => {
    let todayBase: number | null = null;
    let cancelled = false;

    const push = () => {
      const text =
        enabled && todayBase !== null
          ? getString('readerScreen.readingTimer', {
              session: formatTimeShort(getSessionMs()),
              today: formatTimeShort(todayBase + getSessionMs()),
            })
          : '';
      webViewRef.current?.injectJavaScript(
        `if (window.reader?.readingTime) {
          window.reader.readingTime.val = ${JSON.stringify(text)};
        }`,
      );
    };

    if (enabled) {
      getTodayReadingMs()
        .then(ms => {
          if (!cancelled) {
            // Time already saved in this session is in the database too.
            todayBase = ms - getSessionMs();
            push();
          }
        })
        .catch(() => {});
    } else {
      push();
    }
    const timer = setInterval(push, REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [enabled, getSessionMs, webViewRef]);
}
