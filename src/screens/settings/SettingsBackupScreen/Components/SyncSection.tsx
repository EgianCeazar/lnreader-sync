import { useCallback, useEffect, useState } from 'react';
import dayjs from 'dayjs';
import { List } from '@components';
import { ThemeColors } from '@theme/types';
import { showToast } from '@utils/showToast';
import {
  disableSync,
  enableSync,
  getSyncStatus,
  onSyncStatusChange,
  syncNow,
  type SyncStatus,
} from '@services/sync';

const describe = (r: { appliedFields: number; pushedRecords: number }) =>
  `Synced: ${r.appliedFields} change(s) received, ${r.pushedRecords} sent`;

/** Settings → Backup → "Sync with LNReader Desktop". */
export default function SyncSection({ theme }: { theme: ThemeColors }) {
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(() => {
    getSyncStatus()
      .then(setStatus)
      .catch(() => {});
  }, []);
  useEffect(() => {
    refresh();
    const unsubscribe = onSyncStatusChange(refresh);
    return () => {
      unsubscribe();
    };
  }, [refresh]);

  const run = async (fn: () => Promise<string | void>) => {
    if (busy) return;
    setBusy(true);
    try {
      const msg = await fn();
      if (msg) showToast(msg);
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      refresh();
    }
  };

  const statusLine = !status
    ? ''
    : busy
    ? 'Syncing…'
    : status.lastError
    ? `Last sync failed: ${status.lastError}`
    : status.lastSync
    ? `Last synced ${dayjs(status.lastSync).fromNow()}` +
      (status.pending ? ` · ${status.pending} change(s) waiting` : '')
    : 'Not synced yet';

  return (
    <>
      <List.SubHeader theme={theme}>Sync with LNReader Desktop</List.SubHeader>
      {status?.enabled ? (
        <>
          <List.Item
            title={`Sync now${status.email ? ` (${status.email})` : ''}`}
            description={statusLine}
            theme={theme}
            onPress={() => run(async () => describe(await syncNow()))}
          />
          <List.Item
            title="Turn off sync"
            description="Stops syncing. Nothing is deleted on this phone."
            theme={theme}
            onPress={() => run(disableSync)}
          />
        </>
      ) : (
        <List.Item
          title="Turn on sync"
          description="Keeps library, read chapters, progress and bookmarks in sync with LNReader Desktop through your Google Drive app folder."
          theme={theme}
          onPress={() => run(async () => describe(await enableSync()))}
        />
      )}
    </>
  );
}
