import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ override: true });

export const SUPPORTED_LANGUAGES = ['en', 'hi', 'kn'];

function isHttpUrl(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol)
      && !url.username
      && !url.password;
  } catch {
    return false;
  }
}

function isOrigin(value) {
  if (/^chrome-extension:\/\/[a-p]{32}$/.test(value)) return true;
  if (!isHttpUrl(value)) return false;
  return new URL(value).origin === value;
}

function isHttpsUrl(value) {
  if (!isHttpUrl(value)) return false;
  return new URL(value).protocol === 'https:';
}

const envSchema = z.object({
  ANTHROPIC_API_KEY: z.string().trim().optional(),
  ANTHROPIC_MODEL: z.string().trim().default('claude-haiku-5-5'),
  GEMINI_API_KEY: z.string().trim().optional(),
  GEMINI_MODEL: z.string().trim().default('gemini-3.5-flash-lite')
    .transform((value) => (value === 'gemini-2.5-flash' ? 'gemini-3.5-flash-lite' : value)),
  CORS_ORIGIN: z.string().default('http://localhost:5173')
    .transform((value) => value.split(',').map((origin) => origin.trim()).filter(Boolean))
    .pipe(z.array(z.string().refine(isOrigin)).min(1)),
  HISTORY_ENABLED: z.enum(['true', 'false']).default('true').transform((value) => value === 'true'),
  REPORT_SCAM_URL: z.union([
    z.string().url().refine(isHttpsUrl),
    z.literal(''),
  ]).default(''),
  DATABASE_PATH: z.string().default('./scamshield.sqlite'),
  PORT: z.coerce.number().int().positive().default(3001),
});

const result = envSchema.safeParse(process.env);

if (!result.success) {
  console.error('Invalid server configuration:', result.error.flatten().fieldErrors);
  process.exit(1);
}

export const config = { ...result.data, SUPPORTED_LANGUAGES };