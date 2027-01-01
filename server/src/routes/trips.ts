/** Trip budgets and flight price logs. Each trip is one JSON document, checked against `trip` on save. */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { day } from '../shapes.ts';
import type { RouteContext } from './context.ts';
import { money } from './settings.ts';

const text = (max: number) => z.string().trim().max(max);
const amounts = z.object({ p: money.optional(), a: money.optional() });
export const trip = z.object({
  name: text(60).min(1),
  dest: text(60).default(''),
  from: text(3).default(''),
  to: text(3).default(''),
  depart: z.union([day, z.literal('')]).default(''),
  ret: z.union([day, z.literal('')]).default(''),
  people: z.number().int().min(1).max(99).default(1),
  saved: money.default(0),
  quote: money.default(0),
  rt: z.boolean().default(true),
  /** Budget lines by key (flights, stay, ...): p is planned, a is actual. */
  lines: z.record(z.string().max(10), amounts).default({}),
  /** Flight prices seen, by day. */
  log: z.array(z.object({ d: day, p: money })).max(500).default([]),
});

export function tripRoutes(app: FastifyInstance, { db, auth }: RouteContext) {
  app.get('/v1/trips', auth, async (req) => {
    const found = await db.query("SELECT id, data FROM trips WHERE user_id = $1 ORDER BY data->>'depart', id", [req.userId]);
    return { trips: found.rows };
  });

  app.put('/v1/trips/:id', auth, async (req, reply) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    await db.query(
      'INSERT INTO trips VALUES ($1, $2, $3) ON CONFLICT (user_id, id) DO UPDATE SET data = excluded.data',
      [req.userId, id, JSON.stringify(trip.parse(req.body))],
    );
    return reply.code(204).send();
  });

  app.delete('/v1/trips/:id', auth, async (req, reply) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    await db.query('DELETE FROM trips WHERE user_id = $1 AND id = $2', [req.userId, id]);
    return reply.code(204).send();
  });
}
