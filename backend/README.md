# FixMe Backend

Node.js + Express + TypeScript backend for FixMe, backed by
Supabase PostgreSQL. Roles: **client, technician, admin only**
— there is no Commercial role.

Currency: **MAD (DH)** everywhere.

## Status

Phase 4, Steps 1–6: all backend route modules are
implemented — auth, users, technicians (+ verification +
nearby search), repair requests (+ status machine + two-party
completion), offers, wallet/commission/recharge, reviews,
reports, chat, notifications, admin dashboard/settings, and
the AI skeleton. 75 routes under `/api/v1`. See
`../SETUP-STATUS.md` for what is still missing (migration
007 to run in live Supabase, live end-to-end testing,
frontend migration, email provider, GitHub push).

## Prerequisites

- Node.js 20+
- A Supabase project: `https://lxhwabtfnvazbmsqbqeh.supabase.co`
  (already created; see `../SETUP-STATUS.md`)
- The SQL migrations in `../supabase/migrations/` applied in
  order 001 → 007 in the Supabase SQL Editor (001–006 already
  run live and verified; 007 still to run)

## Setup

```bash
cd backend
npm install
cp .env.example .env
# Fill in SUPABASE_URL, SUPABASE_ANON_KEY and
# SUPABASE_SERVICE_ROLE_KEY from your Supabase project.
# NEVER put the service-role key in the frontend.
npm run dev
```

Health check: `GET http://localhost:4000/api/v1/health`

Production build: `npm run build && npm start`

## Structure

```
src/
  config/       env validation, Supabase clients (anon + service role)
  routes/       thin routers, one per module (only /health so far)
  controllers/  request/response handling only
  services/     business logic (wallet, settings, ai)
  middleware/   auth (JWT + role), validation, error handling
  validators/   Zod schemas
  db/           (migrations live in ../supabase/migrations/)
  utils/        errors, pagination, geography
  app.ts        Express app factory
  server.ts     entrypoint
```

## Security rules enforced here

- The Supabase **service-role key is backend-only** and
  bypasses RLS. The frontend uses only the anon key.
- Every request is validated with Zod before any service code
  runs; roles are verified from the Supabase JWT + profile,
  never trusted from the client.
- **Wallet money moves only through the Postgres functions**
  `charge_commission()` and `approve_recharge()` (migration
  005): row locking, idempotency keys
  (`commission:<request_id>`, `recharge:<recharge_id>`),
  balance never below 0. See `src/services/wallet.service.ts`.

## Wallet & commission rules (summary)

- Minimum wallet balance to receive NEW requests: 30 DH
  (admin-configurable, `platform_settings`).
- Commission: 5% of the final price, confirmed by BOTH client
  and technician, deducted exactly once when the repair is
  marked completed.
- If the balance is lower than the commission, the unpaid part
  becomes explicit `commission_debt` — the balance floors at
  0 and the repair is never blocked. Debt CAN grow when
  several already-accepted repairs complete while the wallet
  is low; each commission is recorded per repair.
- New requests stay blocked while ANY debt exists.
- Recharges (Cash / Bank Transfer, min 30 DH, admin-approved
  after manual verification) settle debt FIRST, then credit
  the balance.

## AI / RAG

`src/services/ai.service.ts` is a skeleton on purpose: the
external RAG API is still in development and its contract is
unknown, so no endpoint is invented. The app works fully
without it. Provide the RAG API documentation to enable it.

## Environment

See `.env.example`. Frontend variables live separately in
`../frontend/.env.example`.
