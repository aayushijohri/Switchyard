import { z } from 'zod';
import dotenv from 'dotenv';

dotenv.config();

const ConfigSchema = z.object({
  PORT: z.coerce.number().default(4000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  APP_ORIGIN: z.string().default('http://localhost:5173'),
  TRUST_PROXY: z.string().default('false'),
  LOG_LEVEL: z.string().default('info'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
  BCRYPT_COST: z.coerce.number().int().min(4).max(16).default(12),
});

export type Config = z.infer<typeof ConfigSchema>;

let cachedConfig: Config | null = null;

export function parseTrustProxy(raw: string): boolean | number | string {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === 'false' || trimmed === '0') return false;
  if (trimmed === 'true') return true;
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  return raw.trim();
}

export function getAllowedOrigins(appOriginRaw: string): string[] {
  return appOriginRaw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function getConfig(): Config {
  if (cachedConfig) return cachedConfig;

  const parseResult = ConfigSchema.safeParse(process.env);
  if (!parseResult.success) {
    console.error('CRITICAL: Environment validation failed:');
    for (const issue of parseResult.error.issues) {
      console.error(` - [${issue.path.join('.')}] ${issue.message}`);
    }
    if (process.env.NODE_ENV === 'test') {
      throw new Error(`Environment validation failed: ${JSON.stringify(parseResult.error.issues)}`);
    }
    process.exit(1);
  }

  if (parseResult.data.JWT_ACCESS_SECRET === parseResult.data.JWT_REFRESH_SECRET) {
    const msg = 'JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be distinct cryptographic secrets';
    if (parseResult.data.NODE_ENV === 'production') {
      console.error(`CRITICAL: ${msg}`);
      process.exit(1);
    }
  }

  cachedConfig = parseResult.data;
  return cachedConfig;
}
