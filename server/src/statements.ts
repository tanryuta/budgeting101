/**
 * Reads bank statements on worker threads.
 *
 * Reading a large CSV can take a few seconds of CPU. On the request thread, every other request would wait
 * for it, so the server would seem to freeze during an import. A few workers do the reading instead, one file
 * each at a time, and later files wait their turn in a queue.
 */
import { Worker } from 'node:worker_threads';
import { HttpError } from './errors.ts';
import type { Statement } from './logic.ts';
import type { Answer, Request } from './statement-worker.ts';

type Job = { request: Request; resolve: (s: Statement) => void; reject: (e: Error) => void; timer?: NodeJS.Timeout };

export type StatementReader = {
  read: (csv: string, categories: string[]) => Promise<Statement>;
  close: () => Promise<void>;
};

/**
 * The CSV code stops itself after 5 seconds. This is a second limit, in case a worker stops answering
 * for any other reason: the worker is replaced and the file refused, so no request waits forever.
 */
const STUCK_MS = 15_000;

const tooLong = () => new HttpError(422, 'That file took too long to read. Try a shorter date range.');

export function statementReader(size = 2, { stuckMs = STUCK_MS } = {}): StatementReader {
  const idle: Worker[] = [];
  const busy = new Map<Worker, Job>();
  const queue: Job[] = [];
  let live = 0;
  let nextId = 0;
  let closed = false;
  const stuck = new WeakSet<Worker>();

  function finish(worker: Worker) {
    const job = busy.get(worker)!;
    busy.delete(worker);
    clearTimeout(job.timer);
    return job;
  }

  /** A worker that crashed or was stopped: fail its file, forget it, and let the next file start a new one. */
  function retire(worker: Worker, reason: Error) {
    if (busy.has(worker)) finish(worker).reject(reason);
    const i = idle.indexOf(worker);
    if (i >= 0) idle.splice(i, 1);
    live--;
    next();
  }

  function start() {
    live++;
    const worker = new Worker(new URL('./statement-worker.ts', import.meta.url));
    worker.on('message', (answer: Answer) => {
      const job = finish(worker);
      if (answer.statement) job.resolve(answer.statement);
      else if (answer.timedOut) job.reject(tooLong());
      else job.reject(new Error(`Reading the statement failed: ${answer.error}`));
      idle.push(worker);
      next();
    });
    // 'error' is always followed by 'exit', so only 'exit' retires the worker, exactly once.
    let crash: Error | undefined;
    worker.on('error', (e) => (crash = e as Error));
    worker.on('exit', () => {
      if (!closed) retire(worker, stuck.has(worker) ? tooLong() : (crash ?? new Error('The statement reader stopped unexpectedly')));
    });
    return worker;
  }

  function next() {
    if (closed || !queue.length) return;
    const worker = idle.pop() ?? (live < size ? start() : undefined);
    if (!worker) return; // all busy: the file waits for one to finish
    const job = queue.shift()!;
    busy.set(worker, job);
    job.timer = setTimeout(() => {
      stuck.add(worker);
      void worker.terminate();
    }, stuckMs);
    worker.postMessage(job.request);
  }

  return {
    read(csv, categories) {
      if (closed) return Promise.reject(new Error('The statement reader is closed'));
      return new Promise((resolve, reject) => {
        queue.push({ request: { id: nextId++, csv, categories }, resolve, reject });
        next();
      });
    },
    async close() {
      closed = true;
      const workers = [...idle.splice(0), ...busy.keys()];
      const waiting = [...queue.splice(0), ...[...busy.keys()].map(finish)];
      for (const job of waiting) job.reject(new Error('The server is shutting down'));
      await Promise.all(workers.map((w) => w.terminate()));
    },
  };
}
