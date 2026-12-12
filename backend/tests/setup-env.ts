/**
 * Test environment bootstrap, loaded with `--import` before any
 * test file (see the `test` script in package.json).
 *
 * Importing services pulls in the env-validated Supabase
 * clients, which refuse to load without these variables. The
 * values are dummies: unit tests never make a network call.
 * They are forced (not `??=`) so a developer's real backend/.env
 * — which dotenv would otherwise load — can never be used by a
 * test run. Cross-platform replacement for the old POSIX-only
 * `VAR=value tsx …` prefix, which fails under Windows cmd.exe.
 */
process.env.SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_ANON_KEY = 'test-anon-key';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-key';
process.env.NODE_ENV = 'test';
process.env.FRONTEND_URL = 'http://localhost:5173';
