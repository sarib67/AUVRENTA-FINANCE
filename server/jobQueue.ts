import { randomUUID } from 'node:crypto';
import { recordErrorLog } from './errorTracking.ts';
import { logStructured } from './observability.ts';

export interface JobOptions {
  name: string;
  idempotencyKey?: string;
  maxRetries?: number;
  baseDelayMs?: number;
}

export interface JobQueueStats {
  concurrency: number;
  pending: number;
  running: number;
  completed: number;
  failed: number;
  retried: number;
  deduplicated: number;
}

interface InternalJob {
  id: string;
  name: string;
  idempotencyKey?: string;
  task: () => Promise<void> | void;
  attempts: number;
  maxRetries: number;
  baseDelayMs: number;
}

export class AsyncJobQueue {
  private readonly concurrency: number;
  private readonly queue: InternalJob[] = [];
  private readonly activeKeys = new Set<string>();
  private readonly retryTimers = new Set<ReturnType<typeof setTimeout>>();
  private running = 0;
  private completed = 0;
  private failed = 0;
  private retried = 0;
  private deduplicated = 0;
  private drainResolvers: Array<() => void> = [];

  constructor(options: { concurrency?: number } = {}) {
    this.concurrency = Math.max(1, Math.min(16, Math.floor(options.concurrency ?? 3)));
  }

  enqueue(options: JobOptions, task: () => Promise<void> | void): { accepted: boolean; jobId: string | null } {
    if (options.idempotencyKey) {
      if (this.activeKeys.has(options.idempotencyKey)) {
        this.deduplicated += 1;
        return { accepted: false, jobId: null };
      }
      this.activeKeys.add(options.idempotencyKey);
    }

    const job: InternalJob = {
      id: randomUUID(),
      name: options.name,
      idempotencyKey: options.idempotencyKey,
      task,
      attempts: 0,
      maxRetries: Math.max(0, Math.min(5, options.maxRetries ?? 2)),
      baseDelayMs: Math.max(25, options.baseDelayMs ?? 150),
    };

    this.queue.push(job);
    this.pump();
    return { accepted: true, jobId: job.id };
  }

  private pump(): void {
    while (this.running < this.concurrency && this.queue.length > 0) {
      const job = this.queue.shift()!;
      this.running += 1;
      void this.runJob(job);
    }
    this.checkDrained();
  }

  private checkDrained(): void {
    if (this.running === 0 && this.queue.length === 0 && this.retryTimers.size === 0) {
      const pendingResolvers = this.drainResolvers.splice(0);
      for (const resolve of pendingResolvers) resolve();
    }
  }

  private async runJob(job: InternalJob): Promise<void> {
    job.attempts += 1;
    try {
      await job.task();
      this.completed += 1;
      if (job.idempotencyKey) this.activeKeys.delete(job.idempotencyKey);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Background job failed';
      if (job.attempts <= job.maxRetries) {
        this.retried += 1;
        const delayMs = job.baseDelayMs * 2 ** (job.attempts - 1);
        const timer = setTimeout(() => {
          this.retryTimers.delete(timer);
          this.queue.push(job);
          this.pump();
        }, delayMs);
        timer.unref?.();
        this.retryTimers.add(timer);
      } else {
        this.failed += 1;
        if (job.idempotencyKey) this.activeKeys.delete(job.idempotencyKey);
        logStructured('error', 'background_job_failed', {
          job_name: job.name,
          job_id: job.id,
          attempts: job.attempts,
          error: message,
        });
        try {
          recordErrorLog({
            source: 'server',
            severity: 'error',
            message: `Background job "${job.name}" failed: ${message}`,
            context: `attempts=${job.attempts}`,
            route: `/jobs/${job.name}`,
          });
        } catch {
          // Never crash queue worker
        }
      }
    } finally {
      this.running -= 1;
      this.pump();
    }
  }

  drain(timeoutMs = 5000): Promise<void> {
    if (this.running === 0 && this.queue.length === 0 && this.retryTimers.size === 0) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, timeoutMs);
      this.drainResolvers.push(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  getStats(): JobQueueStats {
    return {
      concurrency: this.concurrency,
      pending: this.queue.length,
      running: this.running,
      completed: this.completed,
      failed: this.failed,
      retried: this.retried,
      deduplicated: this.deduplicated,
    };
  }
}

export const backgroundJobQueue = new AsyncJobQueue({ concurrency: 3 });
