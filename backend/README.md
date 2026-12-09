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
the AI skeleton. **84 routes under `/api/v1`** (75 + 9 added
in the auth/account-management phase, 2026-12-09 — see below).
See `../SETUP-STATUS.md` for what is still missing (live
end-to-end testing, frontend migration, email provider,
GitHub push of this phase).

### Auth & account management (added 2026-12-09)

- **Public signup can never create an admin.** `POST /auth/signup`
  accepts only `client`/`technician` (Zod validator *and* a
  second check in `auth.service.signup()`). `POST
  /auth/complete-profile` clamps `role:"admin"` to `client`.
  Admins are created only by the first-admin script (below)
  or by an existing admin via `PATCH /auth/users/:id/role`.
- **First Super Admin** — designated email
  `mohamedjoud257@gmail.com`. No password is seeded or known:
  souda signs up normally with that email, verifies it, sets
  his own password, then runs (with the backend `.env`):
  `npm run init-admin -- mohamedjoud257@gmail.com`.
  The script refuses unless no admin exists yet, the Auth
  user exists and is email-verified, and the profile is a
  client. It can never create a second admin. See
  `src/scripts/init-first-admin.ts`.
- **Phone numbers** — validated and normalized server-side
  (`src/utils/phone.ts`): Moroccan `06`/`07`/`+212` numbers
  are stored canonically as `+2126XXXXXXXX` /
  `+2127XXXXXXXX`; other valid E.164 numbers pass through.
  Required for technicians (signup and `PUT
  /technicians/me`), optional for clients at signup. Invalid
  numbers are rejected with `VALIDATION_ERROR` and a clear
  message.
- **Technician signup persists the profile in the same flow**
  (added 2026-12-09). `POST /auth/signup` accepts, for
  `role:"technician"` only, an optional `technicianProfile`
  object `{phone?, address?, city?, latitude?, longitude?,
  bio?, specialties?}` and a `services` array (max 10) of
  `{name, deviceTypes?, priceFrom?, description?, active?}`
  — the same shape as `POST /technicians/me/services`. The
  backend creates the `technician_profiles` row
  (`verification_status` `pending`, `availability` `offline`
  — database defaults), the `technician_locations` row, and
  the service rows in the signup flow, and returns
  `technicianProfile: {stored: true, verificationStatus:
  "pending", servicesStored: <n>}`. No session is returned
  before email verification (unchanged). For technicians the
  phone (top-level `phone` or `technicianProfile.phone`) and
  GPS coordinates (`latitude` + `longitude`) are REQUIRED —
  this is the pre-existing registration rule (frontend
  `errGpsRequired`; location-less technicians cannot be
  found by nearby search). For clients, `technicianProfile`
  and `services` are rejected with 400. If any step of the
  technician persistence fails, the Auth user is deleted
  and the FK cascades remove the profile and technician
  rows, so no half-registered technician survives. The
  frontend's local technician draft (`saveTechnicianDraft`)
  is no longer needed for new signups — the data is already
  on the server — but the draft path stays safe: on first
  login the profile already exists, so the draft is skipped,
  and service creation is idempotent by name (below).
- **Service creation is idempotent by name** —
  `POST /technicians/me/services` returns the existing row
  instead of creating a duplicate when the technician
  already has a service with the same name (trimmed,
  case-insensitive). Response shape and 201 status are
  unchanged. This makes signup retries and the frontend's
  first-login draft submission safe against duplicate rows.
- **Email verification is enforced server-side**: `requireAuth`
  rejects unverified accounts with 403 `EMAIL_NOT_VERIFIED`
  (re-checking Supabase Auth once to avoid a stale
  `profiles.email_verified=false` lockout). Verification and
  admin approval are separate: clients need only verification;
  technicians additionally need admin approval (pending →
  approved/rejected in `technician_verifications`).
- **Password recovery is Supabase Auth email only.** This
  backend has NO reset-code endpoint and never issues
  on-screen reset codes.
- **Technician services** — migration `008` adds the
  `services` table (+ `bio`/`specialties` on
  `technician_profiles`, `location_text` on
  `repair_requests`) and the endpoints `GET/POST
  /technicians/me/services`, `PATCH/DELETE
  /technicians/me/services/:id`, `GET
  /technicians/:id/services`. A rejected technician who
  re-submits their profile returns to `pending` for
  re-review; an approved technician stays approved.
- **New read endpoints** — `GET /technicians/public`
  (approved technicians only, no phone numbers, no auth
  needed — landing page), `GET /admin/requests` (all
  requests, status/client/technician filters),
  `GET /requests/assigned` (the technician's own repairs).
- **Admin user management** — `GET /auth/users/:id` now
  returns the full detail (profile + technician profile +
  last 5 verifications + wallet + services); user search
  matches name *or* phone; an admin cannot change their own
  status or role.
- **Signup failure cleanup** — if the profile insert fails
  after the Auth user is created, the orphan Auth user is
  deleted (best effort) so the same email can retry.
- **Rate limiting** — `express-rate-limit` on
  `POST /auth/signup|login|refresh` (30 attempts / 15 min
  per IP → 429).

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

First Super Admin (once, after signing up + verifying
`mohamedjoud257@gmail.com` with your own password):

```bash
npm run init-admin -- mohamedjoud257@gmail.com
```

## Structure

```
src/
  config/       env validation, Supabase clients (anon + service role)
  routes/       thin routers, one per module (auth, technicians,
                requests, offers, wallet, admin, community, health)
  controllers/  request/response handling only
  services/     business logic (auth, technicians, requests,
                wallet, settings, ai, services, …)
  middleware/   auth (JWT + role + email verification),
                validation, error handling, rate limiting
  validators/   Zod schemas (incl. phone normalization)
  scripts/      init-first-admin.ts (first Super Admin only)
  utils/        errors, pagination, geography, phone
  app.ts        Express app factory
  server.ts     entrypoint
```
Migrations live in `../supabase/migrations/` (001–008).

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
