import 'dotenv/config';
import { z } from 'zod';

/**
 * Environment validation. The server refuses to start with a
 * clear error if a required secret is missing, instead of
 * failing mysteriously on the first request.
 *
 * RAG / email variables are optional on purpose: the app must
 * work fully without the RAG API, and Supabase Auth handles
 * verification / password-recovery emails itself.
 */
const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  SUPABASE_URL: z.string().url('SUPABASE_URL must be a valid URL'),
  SUPABASE_ANON_KEY: z.string().min(1, 'SUPABASE_ANON_KEY is required'),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1, 'SUPABASE_SERVICE_ROLE_KEY is required'),
  FRONTEND_URL: z.string().default('http://localhost:5173'),
  EMAIL_PROVIDER: z.string().optional(),
  EMAIL_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  RAG_API_URL: z.string().url().optional(),
  RAG_API_KEY: z.string().optional(),
  // Number of reverse-proxy hops in front of the app (Render =
  // 1). Needed so req.ip is the real client IP: without it the
  // auth rate limiter keys every visitor on the proxy's IP and
  // one shared 30-per-15-min budget blocks everybody. Defaults
  // to 1 in production, 0 (trust nothing) otherwise.
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).optional(),
});

export type Env = z.infer<typeof envSchema>;

// safeParse + a readable message: a missing secret should say
// which variable is missing, not dump a raw ZodError.
const parsedEnv = envSchema.safeParse(process.env);
if (!parsedEnv.success) {
  const lines = parsedEnv.error.issues.map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`);
  throw new Error(`Invalid backend environment configuration:\n${lines.join('\n')}`);
}
export const env: Env = parsedEnv.data;
