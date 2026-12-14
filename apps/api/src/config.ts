import { z } from 'zod';

const csv = (value: string) =>
  value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_HOST: z.string().default('127.0.0.1'),
  API_PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().min(1),
  /** Schlüssel für die Hashes der Sitzungstokens; mindestens 32 Zeichen, zufällig */
  SESSION_SECRET: z.string().min(32),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(30),
  /** true, wenn die API hinter einem Reverse Proxy (Nginx) läuft: dann zählt X-Forwarded-For */
  TRUST_PROXY: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  /** Zusätzlich erlaubte Origins für schreibende Anfragen, kommagetrennt (z. B. https://myfood.example) */
  ALLOWED_ORIGINS: z.string().default('').transform(csv),
  /** Ordner für hochgeladene Bilder (in Docker ein Volume; relativ zum Startordner der API) */
  UPLOAD_DIR: z.string().default('./data/uploads'),
  /** Open Food Facts (Produktabfrage per EAN); Adresse nur für Tests/Spiegel ändern */
  OFF_BASE_URL: z.string().default('https://world.openfoodfacts.org'),
  OFF_USER_AGENT: z.string().default('MyFood-SelfHosted/0.1'),
  LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  LOGIN_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().positive().default(60),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Ungültige Konfiguration (siehe .env.example): ${problems}`);
  }
  return parsed.data;
}
