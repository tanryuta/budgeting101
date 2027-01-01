/**
 * Reads the server's settings from environment variables, once, at start-up. A missing or malformed
 * value stops the server with a message naming it, instead of failing later on the first request.
 */
import { z } from 'zod';

const list = z
  .string()
  .default('')
  .transform((s) => s.split(',').map((v) => v.trim()).filter(Boolean));

const schema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/, error: 'must be a postgresql:// address' }).default('postgresql://localhost/budgeting'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(8000),
  HOST: z.string().default('0.0.0.0'),
  /** Browser origins allowed by CORS, comma separated. The phone app needs none. */
  WEB_ORIGINS: list,
  /** "true" to trust any proxy, or a comma-separated list of proxy addresses or ranges. */
  TRUST_PROXY: z
    .string()
    .default('false')
    .refine((v) => !/^\d+$/.test(v), 'must be true, false or proxy addresses, not a number of hops'),
  /**
   * Claude API key for the AI adviser. Without one, POST /v1/advice gives the rule-based advice.
   * Keep it in the server's environment; it never goes to the app or into the repository.
   */
  ANTHROPIC_API_KEY: z.string().trim().optional().transform((v) => v || undefined),
  /** The Claude model the adviser uses. */
  ADVISER_MODEL: z.string().trim().min(1).default('claude-opus-5-6'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export type Config = ReturnType<typeof readConfig>;

export function readConfig(env: Record<string, string | undefined> = process.env) {
  const read = schema.safeParse(env);
  if (!read.success) {
    const problems = read.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ');
    throw new Error(`The server's settings are not valid: ${problems}`);
  }
  const c = read.data;
  return { ...c, TRUST_PROXY: trustProxy(c.TRUST_PROXY) };
}

/** Fastify's trustProxy takes true, false, or a comma-separated list of addresses. */
const trustProxy = (v: string): boolean | string => (v === 'true' || v === 'false' ? v === 'true' : v);
