import { useCallback, useEffect, useState } from 'react';
import type { DownloadGroup } from '@shared/types';
import type { Navigate } from '../App';
import { Cover } from '../components';
import { errorText, toast, useDataChanged } from '../state';
import {
  confirmDialog,
  EmptyState,
  IconButton,
  openMenu,
  PageHeader,
} from '../ui';

export function DownloadsPage({
  go,
  back,
}: {
  go: Navigate;
  back?: () => void;
}) {
  const [groups, setGroups] = useState<DownloadGroup[] | null>(null);
  const load = useCallback(
    () =>
      window.api
        .getDownloads()
        .then(setGroups)
        .catch(e => toast(errorText(e), 'error')),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);
  useDataChanged(load);
  // Refresh counts during a batch, at most about once a second.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = window.api.onChaptersDownloaded(() => {
      if (!timer) timer = setTimeout(() => ((timer = undefined), load()), 1000);
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [load]);

  const total = (groups ?? []).reduce((n, g) => n + g.chapters, 0);

  const deleteNovel = async (g: DownloadGroup) => {
    if (
      await confirmDialog({
        title: `Delete downloads of ${g.novelName}?`,
        message: `${g.chapters} downloaded chapter(s) will be removed from this PC.`,
        confirmLabel: 'Delete',
        danger: true,
      })
    ) {
      await window.api.deleteNovelDownloads(g.novelId);
      load();
    }
  };

  return (
    <div className="page">
      <PageHeader title="Downloads" back={back}>
        <span className="muted small">{total} chapters</span>
        <IconButton
          icon="menu"
          title="More"
          onClick={e =>
            openMenu(e, [
              {
                label: 'Delete downloads of read chapters',
                icon: 'checkAll',
                onClick: async () => {
                  const n = await window.api.deleteReadDownloads();
                  toast(`Deleted ${n} read chapter${n === 1 ? '' : 's'}`);
                  load();
                },
              },
              {
                label: 'Open task queue',
                icon: 'tasks',
                onClick: () => go({ name: 'tasks' }),
              },
            ])
          }
        />
      </PageHeader>
      {groups && groups.length === 0 && (
        <EmptyState icon="downloads" title="No downloads">
          <p className="muted">
            Download chapters from a novel's page to read them offline.
          </p>
        </EmptyState>
      )}
      <ul className="rows">
        {groups?.map(g => (
          <li key={g.novelId}>
            <div
              className="row"
              role="button"
              tabIndex={0}
              onClick={() =>
                go({
                  name: 'novel',
                  novelId: g.novelId,
                  pluginId: g.pluginId,
                  path: g.path,
                })
              }
              onContextMenu={e =>
                openMenu(e, [
                  {
                    label: 'Delete all downloads',
                    icon: 'delete',
                    danger: true,
                    onClick: () => deleteNovel(g),
                  },
                ])
              }
            >
              <span className="row-cover">
                <Cover src={g.cover} pluginId={g.pluginId} alt={g.novelName} />
              </span>
              <div className="row-text">
                <strong>{g.novelName}</strong>
                <span className="muted small">
                  {g.chapters} downloaded · {g.read} read
                </span>
              </div>
              <span className="row-actions">
                <IconButton
                  icon="delete"
                  title="Delete downloads"
                  onClick={e => {
                    e.stopPropagation();
                    deleteNovel(g);
                  }}
                />
              </span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
