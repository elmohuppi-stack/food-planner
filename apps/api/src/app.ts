import Fastify from 'fastify';
import type { Config } from './config.js';

export function buildApp(config: Config) {
  const app = Fastify({ logger: config.NODE_ENV !== 'test' });

  app.get('/api/v1/health', async () => ({ status: 'ok' }));

  return app;
}
