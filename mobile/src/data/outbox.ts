/**
 * Changes made while the server is unreachable wait here and are sent in order later. Sending one
 * twice is harmless: the device picks each transaction's id and the server's PUT replaces.
 */
export type Change = { method: 'PUT' | 'DELETE'; path: string; body?: object };
export type Store = { load: () => Promise<Change[]>; save: (changes: Change[]) => Promise<void> };
export type Send = (change: Change) => Promise<'sent' | 'rejected' | 'offline'>;

export function makeOutbox(store: Store, send: Send) {
  let chain: Promise<unknown> = Promise.resolve();
  // One operation at a time, so a new change cannot be lost while older ones are being sent.
  const inTurn = <T>(job: () => Promise<T>) => {
    const next = chain.then(job, job);
    chain = next.catch(() => {});
    return next;
  };
  return {
    add: (change: Change) => inTurn(async () => store.save([...(await store.load()), change])),
    /** Returns how many changes are still waiting. A change the server refuses is dropped. */
    flush: () =>
      inTurn(async () => {
        const queue = await store.load();
        while (queue.length) {
          if ((await send(queue[0])) === 'offline') break;
          queue.shift();
          await store.save(queue);
        }
        return queue.length;
      }),
  };
}
