import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { makeOutbox, type Change } from './outbox';
import { readJson, secret, writeJson } from './storage';

/** In development the API runs on the same computer as Expo, so its address can be worked out. */
function serverUrl() {
  if (process.env.EXPO_PUBLIC_API_URL) return process.env.EXPO_PUBLIC_API_URL;
  const host = Platform.OS === 'web' ? window.location.hostname : Constants.expoConfig?.hostUri?.split(':')[0];
  return `http://${host ?? 'localhost'}:8000`;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

let token: string | null = null;
let email = '';
let onSignedOut = () => {};
export const onSessionEnd = (fn: () => void) => (onSignedOut = fn);

export async function request<T = void>(method: string, path: string, body?: object, timeout = 10_000): Promise<T> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeout);
  let res: Response;
  try {
    res = await fetch(serverUrl() + path, {
      method,
      signal: abort.signal,
      headers: { ...(body && { 'content-type': 'application/json' }), ...(token && { authorization: `Bearer ${token}` }) },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new ApiError("Can't reach the server", 0);
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 204) return undefined as T;
  if (res.ok && res.headers.get('content-type')?.startsWith('text/csv')) return (await res.text()) as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token) await forget();
    throw new ApiError(data.error ?? 'Something went wrong', res.status);
  }
  return data as T;
}

export async function restoreSession() {
  token = await secret.get('token');
  email = (await secret.get('email')) ?? '';
  return token ? email : null;
}
export async function signIn(mode: 'login' | 'register', address: string, password: string) {
  const out = await request<{ token: string }>('POST', `/v1/auth/${mode}`, { email: address, password });
  token = out.token;
  email = address.trim().toLowerCase();
  await secret.set('token', token);
  await secret.set('email', email);
  return email;
}
export async function forget() {
  token = null;
  await secret.remove('token');
  onSignedOut();
}

// Each account has its own queue, so changes are never sent under someone else's sign-in.
const queueKey = () => `outbox:${email}`;
export const outbox = makeOutbox(
  { load: () => readJson<Change[]>(queueKey(), []), save: (q) => writeJson(queueKey(), q) },
  async (c) => {
    try {
      await request(c.method, c.path, c.body);
      return 'sent';
    } catch (e) {
      const status = (e as ApiError).status;
      return status >= 400 && status < 500 && status !== 401 && status !== 429 ? 'rejected' : 'offline';
    }
  },
);

/** Read from the server; if it can't be reached, fall back to the last answer for the same request. */
export async function cachedGet<T>(path: string): Promise<{ data: T; offline: boolean }> {
  await outbox.flush();
  const key = `cache:${email}:${path}`;
  try {
    const data = await request<T>('GET', path);
    await writeJson(key, data);
    return { data, offline: false };
  } catch (e) {
    const old = await readJson<T | null>(key, null);
    if ((e as ApiError).status === 0 && old) return { data: old, offline: true };
    throw e;
  }
}
