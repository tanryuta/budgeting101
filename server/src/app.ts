/**
 * Builds the API. Each group of endpoints lives in src/routes; this file wires them together and
 * sets the rules every request shares: how errors look, and how a request is signed in.
 */
import cors from '@fastify/cors';
import Fastify, { type FastifyError, type FastifyRequest, type FastifyServerOptions } from 'fastify';
import { randomUUID } from 'node:crypto';
import { ZodError } from 'zod';
import type { Adviser } from './adviser.ts';
import { sessionUser } from './auth.ts';
import type { Db } from './db.ts';
import { notSignedIn } from './errors.ts';
import { adviceRoutes } from './routes/advice.ts';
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
  interface FastifyInstance {
    /** Every endpoint as "METHOD /path". A test checks that docs/api.md describes each one. */
    endpoints: string[];
  }
}

export type AppOptions = {
  /** Web addresses allowed to call the API from a browser. The phone app needs none. */
  origins?: string[];
  /** Password attempts per address per minute. */
  authLimit?: number;
  /** Statement imports per session per minute. */
  importLimit?: number;
  /** The AI adviser, or null for rule-based advice only (no API key set). */
  adviser?: Adviser | null;
  /** Advice requests per session per hour. */
  adviceLimit?: number;
  log?: boolean | { level: string };
  /** Set when the server sits behind a proxy or load balancer, so rate limits see the real address. */
  trustProxy?: FastifyServerOptions['trustProxy'];
};

export function buildApp(db: Db, opts: AppOptions = {}) {
  const app = Fastify({
    logger: opts.log ?? false,
    bodyLimit: 2 * 1024 * 1024,
    trustProxy: opts.trustProxy ?? false,
    // Every request gets an id that appears in each log line about it and in the X-Request-Id
    // response header. A caller can send its own (a proxy's, say), if it looks like an id.
    requestIdHeader: false,
    genReqId: (req) => {
      const sent = req.headers['x-request-id'];
      return typeof sent === 'string' && /^[\w-]{8,64}$/.test(sent) ? sent : randomUUID();
    },
  });
  app.decorate('endpoints', [] as string[]);
  app.addHook('onRoute', (route) => {
    for (const method of [route.method].flat())
      if (method !== 'HEAD' && method !== 'OPTIONS') app.endpoints.push(`${method} ${route.url}`);
  });
  app.addHook('onRequest', async (req, reply) => {
    reply.header('x-request-id', req.id);
  });
  app.register(cors, { origin: opts.origins ?? false, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] });
  app.decorateRequest('userId', 0);

  // Every error reaches the app as { error: "a sentence the user can read" }.
  app.setErrorHandler((err: FastifyError, req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ error: err.issues[0].message });
    const status = err.statusCode ?? 500;
    if (status < 500) return reply.code(status).send({ error: err.message });
    // The details stay in the log. The id lets a bug report be matched to its log lines.
    req.log.error(err);
    reply.code(status).send({ error: 'Something went wrong', requestId: req.id });
  });

  async function signedIn(req: FastifyRequest) {
    const userId = await sessionUser(db, bearer(req.headers.authorization));
    if (userId === null) throw notSignedIn();
    req.userId = userId;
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
  adviceRoutes(app, ctx, opts);
  return app;
}
