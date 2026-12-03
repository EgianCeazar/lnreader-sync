import { useCallback, useEffect, useState } from 'react';
import type { Category } from '@shared/types';
import { errorText, toast } from '../state';
import {
  confirmDialog,
  EmptyState,
  IconButton,
  PageHeader,
  promptDialog,
} from '../ui';

export function CategoriesPage({ back }: { back?: () => void }) {
  const [cats, setCats] = useState<Category[]>([]);
  const load = useCallback(() => window.api.getCategories().then(setCats), []);
  useEffect(() => {
    load();
  }, [load]);

  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await load();
    } catch (e) {
      toast(errorText(e), 'error');
    }
  };

  return (
    <div className="page narrow">
      <PageHeader title="Categories" back={back}>
        <button
          className="btn"
          onClick={async () => {
            const name = await promptDialog({
              title: 'New category',
              confirmLabel: 'Add',
            });
            if (name) act(() => window.api.addCategory(name));
          }}
        >
          Add category
        </button>
      </PageHeader>
      <p className="muted small page-note">
        Novels are put in categories from their page or with a right-click in
        the library. "Default" is where novels go when they have no category.
      </p>
      {cats.length === 0 && (
        <EmptyState icon="categories" title="No categories" />
      )}
      <ul className="rows">
        {cats.map((c, i) => (
          <li key={c.id}>
            <div className="row static">
              <div className="row-text">
                <strong>{c.name}</strong>
              </div>
              <span className="row-actions">
                <IconButton
                  icon="up"
                  title="Move up"
                  disabled={i === 0}
                  onClick={() => act(() => window.api.moveCategory(c.id, -1))}
                />
                <IconButton
                  icon="down"
                  title="Move down"
                  disabled={i === cats.length - 1}
                  onClick={() => act(() => window.api.moveCategory(c.id, 1))}
                />
                {c.id > 2 && (
                  <>
                    <IconButton
                      icon="edit"
                      title="Rename"
                      onClick={async () => {
                        const name = await promptDialog({
                          title: 'Rename category',
                          value: c.name,
                        });
                        if (name)
                          act(() => window.api.renameCategory(c.id, name));
                      }}
                    />
                    <IconButton
                      icon="delete"
                      title="Delete"
                      onClick={async () => {
                        if (
                          await confirmDialog({
                            title: `Delete "${c.name}"?`,
                            message: 'Novels in it stay in your library.',
                            confirmLabel: 'Delete',
                            danger: true,
                          })
                        )
                          act(() => window.api.deleteCategory(c.id));
                      }}
                    />
                  </>
                )}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
