/** Runs on a worker thread: reads one statement per message. See statements.ts. */
import { parentPort } from 'node:worker_threads';
import { readStatement } from './logic.ts';

export type Request = { id: number; csv: string; categories: string[] };
export type Answer = { id: number; statement?: ReturnType<typeof readStatement>; error?: string; timedOut?: boolean };

parentPort!.on('message', ({ id, csv, categories }: Request) => {
  let answer: Answer;
  try {
    answer = { id, statement: readStatement(csv, categories) };
  } catch (e) {
    const message = (e as Error).message;
    // The CSV code runs with a 5 second limit (see logic.ts).
    answer = { id, error: message, timedOut: /timed out/i.test(message) };
  }
  parentPort!.postMessage(answer);
});
