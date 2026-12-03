// Background tasks (library updates, chapter downloads), run one at a time
// like LNReader's task queue. The renderer shows them on the Task queue
// screen and gets a "tasks:changed" event whenever one moves.
import type { Task } from '@shared/types';

export interface TaskContext {
  /** Reports progress; throws if the task was cancelled. */
  progress(done: number, detail?: string): void;
  readonly cancelled: boolean;
  setTotal(total: number): void;
}

type Runner = (ctx: TaskContext) => Promise<void>;

export class TaskQueue {
  private tasks: Task[] = [];
  private runners = new Map<number, Runner>();
  private cancelled = new Set<number>();
  private nextId = 1;
  private running = false;
  private emitTimer: NodeJS.Timeout | null = null;

  constructor(private onChange: (tasks: Task[]) => void) {}

  list(): Task[] {
    return this.tasks.map(t => ({ ...t }));
  }

  /** True if a task of this kind is waiting or running. */
  has(kind: Task['kind']) {
    return this.tasks.some(
      t => t.kind === kind && (t.status === 'queued' || t.status === 'running'),
    );
  }

  add(kind: Task['kind'], title: string, total: number, run: Runner) {
    const task: Task = {
      id: this.nextId++,
      kind,
      title,
      done: 0,
      total,
      status: 'queued',
    };
    this.tasks.push(task);
    this.runners.set(task.id, run);
    this.emit();
    this.pump();
    return task.id;
  }

  cancel(id: number) {
    const t = this.tasks.find(x => x.id === id);
    if (!t) return;
    this.cancelled.add(id);
    if (t.status === 'queued') t.status = 'cancelled';
    this.emit();
  }

  clearFinished() {
    this.tasks = this.tasks.filter(
      t => t.status === 'queued' || t.status === 'running',
    );
    this.emit();
  }

  private async pump() {
    if (this.running) return;
    const task = this.tasks.find(t => t.status === 'queued');
    if (!task) return;
    this.running = true;
    task.status = 'running';
    this.emit();
    const run = this.runners.get(task.id)!;
    const cancelled = this.cancelled;
    const ctx: TaskContext = {
      progress: (done, detail) => {
        if (this.cancelled.has(task.id)) throw new CancelledError();
        task.done = done;
        if (detail !== undefined) task.detail = detail;
        this.emit();
      },
      get cancelled() {
        return cancelled.has(task.id);
      },
      setTotal: total => {
        task.total = total;
        this.emit();
      },
    };
    try {
      await run(ctx);
      task.status = this.cancelled.has(task.id) ? 'cancelled' : 'done';
    } catch (e) {
      if (e instanceof CancelledError || this.cancelled.has(task.id)) {
        task.status = 'cancelled';
      } else {
        task.status = 'failed';
        task.detail = e instanceof Error ? e.message : String(e);
      }
    } finally {
      this.runners.delete(task.id);
      this.running = false;
      // Keep the list short: drop old finished tasks.
      const finished = this.tasks.filter(
        t => t.status !== 'queued' && t.status !== 'running',
      );
      if (finished.length > 30) {
        const drop = new Set(finished.slice(0, finished.length - 30));
        this.tasks = this.tasks.filter(t => !drop.has(t));
      }
      this.emit();
      this.pump();
    }
  }

  /** Progress events are throttled to ~5 per second. */
  private emit() {
    if (this.emitTimer) return;
    this.emitTimer = setTimeout(() => {
      this.emitTimer = null;
      this.onChange(this.list());
    }, 200);
  }
}

export class CancelledError extends Error {
  constructor() {
    super('Cancelled');
  }
}

export const sleep = (ms: number) =>
  new Promise<void>(resolve => setTimeout(resolve, ms));
