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

export async function startSession(db: Db, userId: number) {
  const token = randomBytes(32).toString('base64url');
  await db.query('DELETE FROM sessions WHERE user_id = $1 AND expires_at <= now()', [userId]);
  await db.query("INSERT INTO sessions VALUES ($1, $2, now() + interval '30 days')", [tokenHash(token), userId]);
  return token;
}
