import { useTasks } from '../App';
import { Icon } from '../icons';
import { EmptyState, IconButton, PageHeader, Progress } from '../ui';

export function TasksPage({ back }: { back?: () => void }) {
  const tasks = useTasks();
  const finished = tasks.some(
    t => t.status !== 'queued' && t.status !== 'running',
  );
  return (
    <div className="page narrow">
      <PageHeader title="Task queue" back={back}>
        {finished && (
          <button
            className="btn ghost small"
            onClick={() => window.api.clearFinishedTasks()}
          >
            Clear finished
          </button>
        )}
      </PageHeader>
      {tasks.length === 0 && (
        <EmptyState icon="tasks" title="No tasks">
          <p className="muted">Library updates and downloads show up here.</p>
        </EmptyState>
      )}
      <ul className="rows">
        {[...tasks].reverse().map(t => (
          <li key={t.id}>
            <div className="row static task">
              <Icon name={t.kind === 'update' ? 'refresh' : 'download'} />
              <div className="row-text">
                <strong>{t.title}</strong>
                <span className="muted small">
                  {statusText(t.status)} · {t.done}/{t.total}
                  {t.detail ? ` · ${t.detail}` : ''}
                </span>
                {(t.status === 'running' || t.status === 'queued') && (
                  <Progress value={t.done} max={t.total} />
                )}
              </div>
              {(t.status === 'running' || t.status === 'queued') && (
                <span className="row-actions">
                  <IconButton
                    icon="close"
                    title="Cancel"
                    onClick={() => window.api.cancelTask(t.id)}
                  />
                </span>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

const statusText = (s: string) =>
  ({
    queued: 'Waiting',
    running: 'Running',
    done: 'Done',
    failed: 'Failed',
    cancelled: 'Cancelled',
  }[s] ?? s);
