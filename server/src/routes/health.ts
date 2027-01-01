/**
 * Checks for a load balancer or uptime monitor. Neither needs a session.
 * - /health: the process is up and answering (restart it if not).
 * - /ready: it can also reach the database (send it traffic only if so).
 */
import type { FastifyInstance } from 'fastify';
import type { RouteContext } from './context.ts';

export function healthRoutes(app: FastifyInstance, { db }: RouteContext) {
  app.get('/health', async () => ({ ok: true }));

  app.get('/ready', async (req, reply) => {
    try {
      await db.query('SELECT 1');
      return { ok: true, database: 'up' };
    } catch (e) {
      req.log.warn(e, 'Database check failed');
      return reply.code(503).send({ ok: false, database: 'down' });
    }
  });
}
