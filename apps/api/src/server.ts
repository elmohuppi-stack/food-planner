import { buildApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const app = buildApp(config);

app.listen({ host: config.API_HOST, port: config.API_PORT }).catch((err) => {
  app.log.error(err);
  process.exit(1);
});
