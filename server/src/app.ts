/**
 * Builds the API. Each group of endpoints lives in src/routes; this file wires them together and
 * sets the rules every request shares: how errors look, and how a request is signed in.
 */
import cors from '@fastify/cors';
import Fastify, { type FastifyError, type FastifyRequest, type FastifyServerOptions } from 'fastify';
import { ZodError } from 'zod';
import { tokenHash } from './auth.ts';
import type { Db } from './db.ts';
import { notSignedIn } from './errors.ts';
import { authRoutes, bearer } from './routes/auth.ts';
import { backupRoutes } from './routes/backup.ts';
import { healthRoutes } from './routes/health.ts';
import type { RouteContext } from './routes/context.ts';
import { importRoutes } from './routes/imports.ts';
import { reportRoutes } from './routes/reports.ts';
import { settingsRoutes } from './routes/settings.ts';
import { transactionRoutes } from './routes/transactions.ts';
import { tripRoutes } from './routes/trips.ts';

declare module 'fastify' {
  interface FastifyRequest {
    userId: number;
  }
}

export type AppOptions = {
  /** Web addresses allowed to call the API from a browser. The phone app needs none. */
  origins?: string[];
  /** Password attempts per address per minute. */
  authLimit?: number;
  /** Statement imports per session per minute. */
  importLimit?: number;
  log?: boolean | { level: string };
  /** Set when the server sits behind a proxy or load balancer, so rate limits see the real address. */
  trustProxy?: FastifyServerOptions['trustProxy'];
};

export function buildApp(db: Db, opts: AppOptions = {}) {
  const app = Fastify({
    logger: opts.log ?? false,
    bodyLimit: 2 * 1024 * 1024,
    trustProxy: opts.trustProxy ?? false,
  });
  app.register(cors, { origin: opts.origins ?? false, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] });
  app.decorateRequest('userId', 0);

  // Every error reaches the app as { error: "a sentence the user can read" }.
  app.setErrorHandler((err: FastifyError, req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ error: err.issues[0].message });
    const status = err.statusCode ?? 500;
    if (status >= 500) req.log.error(err);
    reply.code(status).send({ error: status >= 500 ? 'Something went wrong' : err.message });
  });

  async function signedIn(req: FastifyRequest) {
    const found = await db.query('SELECT user_id FROM sessions WHERE token_hash = $1 AND expires_at > now()', [
      tokenHash(bearer(req.headers.authorization)),
    ]);
    if (!found.rowCount) throw notSignedIn();
    req.userId = found.rows[0].user_id;
  }
  const ctx: RouteContext = { db, auth: { preHandler: signedIn } };

  healthRoutes(app, ctx);
  authRoutes(app, ctx, opts);
  transactionRoutes(app, ctx);
  reportRoutes(app, ctx);
  settingsRoutes(app, ctx);
  importRoutes(app, ctx, opts);
  tripRoutes(app, ctx);
  backupRoutes(app, ctx);
  return app;
}
