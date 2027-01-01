import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Db } from './db.ts';

const derive = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await derive(password, salt, 64)).toString('hex')}`;
}
export async function checkPassword(password: string, stored: string) {
  const [salt, key] = stored.split(':');
  return timingSafeEqual(await derive(password, Buffer.from(salt, 'hex'), 64), Buffer.from(key, 'hex'));
}

/** Only a hash of each session token is stored, so a leaked table cannot be used to sign in. */
export const tokenHash = (token: string) => createHash('sha256').update(token).digest();

/**
 * A session ends after 30 days without use. Using it pushes that back, but never past a year from
 * sign-in, so every device signs in again at least once a year.
 */
const IDLE = "interval '30 days'";
const LONGEST = "interval '365 days'";

export async function startSession(db: Db, userId: number) {
  const token = randomBytes(32).toString('base64url');
  await db.query('DELETE FROM sessions WHERE user_id = $1 AND expires_at <= now()', [userId]);
  await db.query(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + ${IDLE})`, [
    tokenHash(token),
    userId,
  ]);
  return token;
}

/** The user a token signs in, or null if it is unknown or has expired. */
export async function sessionUser(db: Db, token: string): Promise<number | null> {
  const hash = tokenHash(token);
  const found = await db.query(
    `SELECT user_id, last_seen_at < now() - interval '1 hour' AS stale
     FROM sessions WHERE token_hash = $1 AND expires_at > now()`,
    [hash],
  );
  if (!found.rowCount) return null;
  // Renewing on every request would turn each read into a write, so it happens once an hour at most.
  if (found.rows[0].stale)
    await db.query(
      `UPDATE sessions SET last_seen_at = now(), expires_at = least(now() + ${IDLE}, created_at + ${LONGEST})
       WHERE token_hash = $1`,
      [hash],
    );
  return found.rows[0].user_id;
}
