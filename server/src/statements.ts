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

type Waiting = { request: Request; resolve: (s: Statement) => void; reject: (e: Error) => void };

export type StatementReader = {
  read: (csv: string, categories: string[]) => Promise<Statement>;
  close: () => Promise<void>;
};

export function statementReader(size = 2): StatementReader {
  const idle: Worker[] = [];
  const busy = new Map<Worker, Waiting>();
  const queue: Waiting[] = [];
  let started = 0;
  let nextId = 0;
  let closed = false;

  function start() {
    started++;
    const worker = new Worker(new URL('./statement-worker.ts', import.meta.url));
    worker.on('message', (answer: Answer) => {
      const job = busy.get(worker)!;
      busy.delete(worker);
      if (answer.statement) job.resolve(answer.statement);
      else if (answer.timedOut) job.reject(new HttpError(422, 'That file took too long to read. Try a shorter date range.'));
      else job.reject(new Error(`Reading the statement failed: ${answer.error}`));
      idle.push(worker);
      next();
    });
    // A worker that crashes takes only its own file with it; the next file gets a fresh worker.
    worker.on('error', (e) => {
      busy.get(worker)?.reject(e as Error);
      busy.delete(worker);
      started--;
      next();
    });
    return worker;
  }

  function next() {
    if (closed || !queue.length) return;
    const worker = idle.pop() ?? (started < size ? start() : undefined);
    if (!worker) return; // all busy: the job waits for one to finish
    const job = queue.shift()!;
    busy.set(worker, job);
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
      for (const job of [...queue.splice(0), ...busy.values()]) job.reject(new Error('The server is shutting down'));
      await Promise.all([...idle, ...busy.keys()].map((w) => w.terminate()));
    },
  };
}
