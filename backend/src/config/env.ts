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
});

export type Env = z.infer<typeof envSchema>;

export const env: Env = envSchema.parse(process.env);
