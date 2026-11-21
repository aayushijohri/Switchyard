import { z } from 'zod';
import dotenv from 'dotenv';

dotenv.config();

const ConfigSchema = z.object({
  PORT: z.coerce.number().default(4000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  APP_ORIGIN: z.string().default('http://localhost:5173'),
  LOG_LEVEL: z.string().default('info'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
  BCRYPT_COST: z.coerce.number().default(12),
});

export type Config = z.infer<typeof ConfigSchema>;

let cachedConfig: Config | null = null;

export function getConfig(): Config {
  if (cachedConfig) return cachedConfig;

  const parseResult = ConfigSchema.safeParse(process.env);
  if (!parseResult.success) {
    console.error('CRITICAL: Environment validation failed:');
    for (const issue of parseResult.error.issues) {
      console.error(` - [${issue.path.join('.')}] ${issue.message}`);
    }
    // In test environment, fallback or throw error
    if (process.env.NODE_ENV === 'test') {
      throw new Error(`Environment validation failed: ${JSON.stringify(parseResult.error.issues)}`);
    }
    process.exit(1);
  }

  cachedConfig = parseResult.data;
  return cachedConfig;
}
