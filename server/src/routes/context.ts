import type { FastifyRequest } from 'fastify';
import type { Db } from '../db.ts';

/** What every route module is given: the database, and the hook that signs a request in. */
export type RouteContext = {
  db: Db;
  /** Spread into a route's options to require a session: `app.get(path, auth, handler)`. */
  auth: { preHandler: (req: FastifyRequest) => Promise<void> };
};
