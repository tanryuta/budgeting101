import { buildApp } from './app.ts';
import { connect, migrate } from './db.ts';

const db = connect(process.env.DATABASE_URL ?? 'postgresql://localhost/budgeting');
await migrate(db);
const app = buildApp(db, { log: true, origins: process.env.WEB_ORIGINS?.split(',') });
await app.listen({ port: Number(process.env.PORT ?? 8000), host: '0.0.0.0' });
