/** Accounts and sessions. */
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { checkPassword, hashPassword, startSession, tokenHash } from '../auth.ts';
import { withTransaction, type Queryable } from '../db.ts';
import { HttpError } from '../errors.ts';
import type { RouteContext } from './context.ts';

const password = z.string().min(10, 'Use at least 10 characters').max(200);
const credentials = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()).pipe(z.string().max(200)),
  password,
});
const passwordChange = z.object({ current: z.string().max(200), next: password });

export const bearer = (header?: string) => header?.replace(/^Bearer /, '') ?? '';

export function authRoutes(app: FastifyInstance, { db, auth }: RouteContext, opts: { authLimit?: number }) {
  app.register(async (api) => {
    // Password endpoints are limited per address to slow down guessing.
    await api.register(rateLimit, { max: opts.authLimit ?? 10, timeWindow: '1 minute' });
    const decoy = await hashPassword(randomUUID());

    api.post('/v1/auth/register', async (req, reply) => {
      const { email, password } = credentials.parse(req.body);
      const made = await db.query(
        'INSERT INTO users (email, password_hash) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING RETURNING id',
        [email, await hashPassword(password)],
      );
      if (!made.rowCount) return reply.code(409).send({ error: 'That email already has an account' });
      return reply.code(201).send({ token: await startSession(db, made.rows[0].id) });
    });

    api.post('/v1/auth/login', async (req, reply) => {
      const { email, password } = credentials.parse(req.body);
      const found = await db.query('SELECT id, password_hash FROM users WHERE email = $1', [email]);
      // Hash even when the email is unknown, so timing does not reveal which emails exist.
      const ok = await checkPassword(password, found.rows[0]?.password_hash ?? decoy);
      if (!ok || !found.rowCount) return reply.code(401).send({ error: 'Wrong email or password' });
      return { token: await startSession(db, found.rows[0].id) };
    });

    /**
     * Needs the current password as well as a session, so a phone left unlocked cannot be used to
     * take over the account. Every other device is signed out; this one stays signed in.
     */
    api.put('/v1/me/password', auth, async (req, reply) => {
      const { current, next } = passwordChange.parse(req.body);
      await checkCurrent(db, req.userId, current);
      if (current === next) throw new HttpError(400, 'Choose a password you have not used here');
      await withTransaction(db, async (tx) => {
        await tx.query('UPDATE users SET password_hash = $2 WHERE id = $1', [req.userId, await hashPassword(next)]);
        await signOutOthers(tx, req.userId, req.headers.authorization);
      });
      return reply.code(204).send();
    });

    /** Deleting the account cannot be undone, so it also needs the password, not only a session. */
    api.delete('/v1/me', auth, async (req, reply) => {
      const { password: typed } = z.object({ password: z.string().max(200) }, 'Enter your password to delete the account').parse(req.body);
      await checkCurrent(db, req.userId, typed);
      await db.query('DELETE FROM users WHERE id = $1', [req.userId]);
      return reply.code(204).send();
    });
  });

  /** Devices signed in to this account, newest use first. Tokens are never shown, only when each was used. */
  app.get('/v1/sessions', auth, async (req) => {
    const found = await db.query(
      `SELECT token_hash = $2 AS current, created_at AS "signedInAt", last_seen_at AS "lastSeenAt"
       FROM sessions WHERE user_id = $1 AND expires_at > now() ORDER BY last_seen_at DESC`,
      [req.userId, tokenHash(bearer(req.headers.authorization))],
    );
    return { sessions: found.rows };
  });

  /** Signs out every other device, for a lost phone. Answers how many were signed out. */
  app.post('/v1/auth/logout-others', auth, async (req) => ({
    signedOut: await signOutOthers(db, req.userId, req.headers.authorization),
  }));

  app.post('/v1/auth/logout', auth, async (req, reply) => {
    await db.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash(bearer(req.headers.authorization))]);
    return reply.code(204).send();
  });


}

/** 403 rather than 401, so the app does not take a mistyped password as a lost session. */
async function checkCurrent(db: Queryable, userId: number, password: string) {
  const found = await db.query('SELECT password_hash FROM users WHERE id = $1', [userId]);
  if (!(await checkPassword(password, found.rows[0].password_hash))) throw new HttpError(403, 'Your password is not right');
}

async function signOutOthers(db: Queryable, userId: number, header?: string) {
  const gone = await db.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [userId, tokenHash(bearer(header))]);
  return gone.rowCount ?? 0;
}
