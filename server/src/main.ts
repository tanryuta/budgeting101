/** Starts the API: read settings, bring the database up to date, listen, and stop cleanly when asked. */
import { claudeAdviser } from './adviser.ts';
import { buildApp } from './app.ts';
import { readConfig } from './config.ts';
import { connect, migrate } from './db.ts';

const config = readConfig();
const db = connect(config.DATABASE_URL);
const app = buildApp(db, {
  log: { level: config.LOG_LEVEL },
  origins: config.WEB_ORIGINS.length ? config.WEB_ORIGINS : undefined,
  trustProxy: config.TRUST_PROXY,
  adviser: config.ANTHROPIC_API_KEY ? claudeAdviser(config.ANTHROPIC_API_KEY, config.ADVISER_MODEL) : null,
});

const ran = await migrate(db);
if (ran.length) app.log.info({ migrations: ran }, 'Database updated');
await app.listen({ port: config.PORT, host: config.HOST });

// On a deploy or Ctrl+C: stop taking new requests, let the ones in progress finish, then close the pool.
for (const signal of ['SIGTERM', 'SIGINT'] as const)
  process.once(signal, async () => {
    app.log.info(`${signal}: shutting down`);
    const force = setTimeout(() => process.exit(1), 10_000).unref();
    await app.close();
    await db.end();
    clearTimeout(force);
    process.exit(0);
  });
