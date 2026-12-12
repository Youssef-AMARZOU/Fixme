# FixMe Backend + Supabase — Setup Status

Phase 4, Steps 1–6 (backend route modules implemented) + Auth & Account Management phase (2026-12-09) + Audit fixes (migration 010, 2026-12-10). Updated: 2026-12-10.

## Full audit + fixes — 2026-12-12 (migration 011 NOT run live yet)

**Action required:** run `supabase/migrations/011_rls_hardening.sql` in the Supabase SQL Editor (after 010), then the VERIFY queries at the bottom of the file. It changes no data and is safe to re-run.

- **Migration 011 — RLS recursion (pre-existing bug in 006):** the `repair_requests` and `offers` policies referenced each other, so every signed-in (anon-key) query on requests / offers / request images failed with `42P17 infinite recursion`. Replaced by SECURITY DEFINER helpers with the same access rules.
- **Migration 011 — privileged columns:** triggers stop signed-in users writing `profiles.role / account_status / email_verified`, `technician_profiles.verification_status`, request status / final price / accepted offer, offer status, recharge / report status directly through PostgREST; direct offer inserts are refused; `accept_offer / charge_commission / approve_recharge / expire_offers` are no longer executable by anon / authenticated. Backend (service_role) unaffected.
- **Auth:** signup / login / refresh now use a fresh Supabase client per call (a shared client held the last user's session); logout now revokes the caller's own session (it used to call `signOut()` on the shared client).
- **Authorization:** non-admins only see approved technicians (`GET /technicians`, `GET /technicians/:id`); request-image and recharge-proof paths must be inside the owner's storage folder (checked on attach and before signing URLs).
- **Correctness:** `?unreadOnly=false` / `?active=false` were parsed as `true`; platform settings set to 0 fell back to defaults; admin dashboard counts were capped at 1000 rows; malformed JSON returned 500; empty request PATCH hit the database.
- **API:** validation errors now include `error.details[] = { field, message }` and the first message as `error.message`; duplicate phone returns 409 `PHONE_IN_USE`; raw database errors are no longer returned to clients (logged server-side instead).
- **Security dependency:** zod 3 → 4.6.7 (GHSA-mrhx-c7xc-m3w5). `npm audit --omit=dev`: 0 vulnerabilities.
- **Proxy:** `trust proxy` is set in production (`TRUST_PROXY_HOPS`, default 1) so the auth rate limiter is per client, not shared by everyone behind Render's proxy.
- **Demo frontend (`client/` + `server/`):** the app now signs out a stale stored session (a stale technician id used to appear signed in via the public technician list).
- **Tests:** `npm test` (now cross-platform) — 47/47 pass. Migrations 001–011 verified on PGlite + PostGIS with attack / normal-access / full commission-flow checks (26/26).

## Audit fixes — DONE 2026-12-10 (backend only, migration 010 NOT run live yet)

85 routes under `/api/v1` (was 84 — one new public route). Migration 010 created, **NOT run live yet — run in the Supabase SQL Editor after 009** (see "How to apply migration 010" below).

- **HIGH bug fixed — re-signup could delete a real account:** Supabase `signUp` does not error on an existing email (it returns the existing user). The old catch block then deleted the Auth user on the failed profile insert, destroying the pre-existing account. `signup()` now checks first (profiles row exists, or the Auth user predates the call) and returns 409 `ACCOUNT_EXISTS` with a generic message, deleting nothing. Orphan cleanup now only ever runs for an Auth user this call actually created. Guard logic is unit-tested (`isPreExistingAccount`, 5 cases).
- **Client phone is now REQUIRED** (was optional): `POST /auth/signup` for role `client` rejects a missing/invalid phone with 400. Client phone is stored normalized to `+212` like technicians'.
- **Client location (migration 010):** `profiles` gains `location geography(Point, 4326)`, `location_text`, `city`. Signup accepts optional `clientLocation {latitude, longitude, locationText?, city?}` for clients (lat/lng are a pair — both or neither, validated ranges); `PATCH /auth/me` accepts the same fields. Coordinates are stored as PostGIS geography so nearby search can use them later.
- **Device categories + structured specialties (migration 010):** new `device_categories` table seeded with the 6 brief categories, `specialties` table seeded with the 21 per-category specialties, `technician_device_categories` and `technician_specialties` join tables with RLS mirroring the services policies (owner manages own, approved technicians public to signed-in users, admin reads all). Signup/PATCH accept `deviceCategories` (slugs), `specialties` (array of names), `customSpecialties` (array); a legacy free-text `specialties` string is still accepted as a single-item array. Unknown specialty names do not fail signup — they land in `technician_profiles.custom_specialties`. The legacy `specialties` text column is kept (comma-joined copy) for backward compatibility. New public route `GET /technicians/device-categories` returns categories with their specialties for the registration form (no auth — the form needs it before signup).
- **Technician service area (migration 010):** `technician_profiles` gains `service_area_km numeric CHECK (>= 0)`, `service_area_text`, `custom_specialties text[]`. `city` is now REQUIRED for technicians at signup. Accepted in signup `technicianProfile` and in `PUT /technicians/me`.
- **Services duplicate race closed (migration 010):** unique index on `services (technician_id, lower(trim(name)))` — the application-level idempotency check could not close concurrent inserts. Exact duplicates are removed first (earliest row kept); no user data is otherwise touched.
- **complete-profile fix:** when the resulting role is technician, a `technician_profiles` row (pending/offline) is now created if missing (requires a phone — `technician_profiles.phone` is NOT NULL; without one the row is created later by `PUT /technicians/me`). A technician can no longer end up role-only with nothing for an admin to approve.
- **Verification decision guard:** `decideVerification` now only accepts a technician currently `pending`; approving/rejecting an already decided technician returns 409 `INVALID_VERIFICATION_STATE` instead of appending a second verification row.
- **Signup response:** `technicianProfile` now also returns `deviceCategoriesStored` and `specialtiesStored` counts.
- **frontend/.env.example:** `VITE_API_URL` now points at the production backend `https://fixme-backend-xpmx.onrender.com/api/v1` (localhost kept as a commented local-dev alternative).
- **Tests:** `backend/tests/validators.test.ts` (new — the repo had no committed test files before; earlier "17/17" runs were ad-hoc) — 23/23 pass via `npm test` (node:test + tsx, dummy Supabase env vars set by the script). Covers client phone required, client location pair validation, technician city/GPS/categories, specialties string→array compat, and the pre-existing-account guard.
- **Verification (no live Supabase):** `npx tsc --noEmit` clean; `npm run build` succeeds; route inventory from the built app: **85 routes**; dummy-env smoke test: health 200, `/auth/me` 401, client signup without phone 400, client signup with latitude-only location 400, technician signup without city 400, admin-role signup 400, unknown route 404; grep clean for secrets; `dist/` kept from the build (rebuilt by Render on deploy).
- **NOT verified without live Supabase:** migration 010 SQL has not run against the real project; the new tables/columns/RLS policies, the signup persistence of client location / categories / specialties, the 409 guard against a real duplicate email, and `GET /technicians/device-categories` against real data all need the live Phase 5 retest after 010 is applied.

### How to apply migration 010 (Supabase SQL Editor, after 009)

1. Open the Supabase dashboard → SQL Editor → New query.
2. Paste the full contents of `supabase/migrations/010_client_location_device_categories.sql` and Run.
3. Verify with the queries at the bottom of the file: `profiles` has `location`/`location_text`/`city`; `technician_profiles` has `service_area_km`/`service_area_text`/`custom_specialties`; 6 device categories; 21 specialties; RLS on for all 4 new tables; the `services_technician_name_unique_idx` index exists.
4. Deploy the backend (Render redeploys on push to `main`) — the code is backward compatible with the old schema ONLY for clients without a location; technician signup with the new fields requires 010 applied first (otherwise the insert fails with an unknown-column error and signup returns 400).

## Auth & account management phase — DONE 2026-12-09 (backend only, NOT live-tested yet)

84 routes under `/api/v1` (was 75). Migration 008 added (NOT run live yet — run in the SQL Editor).

### Signup now persists the technician profile + services (added 2026-12-09 22:56 UTC)

- `POST /auth/signup` accepts, for `role:"technician"` only, `technicianProfile {phone?, address?, city?, latitude?, longitude?, bio?, specialties?}` and `services [{name, deviceTypes?, priceFrom?, description?, active?}]` (max 10). The backend creates the `technician_profiles` row (`pending`/`offline` defaults), the `technician_locations` row, and the service rows in the signup flow, and returns `technicianProfile: {stored: true, verificationStatus: "pending", servicesStored: n}`. No session before email verification (unchanged). Phone (top-level or in the profile) and GPS coordinates are REQUIRED for technicians (pre-existing registration rule — frontend `errGpsRequired`); clients sending `technicianProfile`/`services` get 400. On any failure the Auth user is deleted and FK cascades remove the profile + technician rows — no half-registered technician survives.
- `POST /technicians/me/services` is now idempotent by service name (trim + case-insensitive): re-creating an existing name returns the existing row, no duplicate. Response shape and 201 status unchanged. This makes signup retries and the frontend's first-login draft submission safe. The local technician draft is no longer needed for new signups (the data is on the server at signup); the draft path stays safe because the profile already exists on first login so it is skipped.
- No new routes (still 84), no new migration (tables from 002/008). Verification: `tsc --noEmit` clean, `npm run build` ok, smoke test dummy env: health 200, admin signup 400, technician signup with bad phone 400, missing GPS 400, missing phone 400, client with technicianProfile 400, client with services 400, unauthenticated `/auth/me` 401, unknown route 404, valid technician signup passes validation and fails only at the dummy Supabase host (`SIGNUP_FAILED`, fetch failed — expected), no-env start refuses, `dist/` removed.
- Frontend change still needed (artifact edit): send `technicianProfile` + `services` in the signup payload (map the form's comma-separated service names to `[{name}]`) and drop `saveTechnicianDraft` for new signups; keep the draft-submission path as a fallback for accounts created before this fix.

- **Security fix:** public signup accepts only `client`/`technician` (validator + service both enforce it);
  `complete-profile` clamps `role:"admin"` to `client`. Admins only via first-admin script or an existing
  admin (`PATCH /auth/users/:id/role`).
- **First Super Admin:** `npm run init-admin -- mohamedjoud257@gmail.com` (script in
  `backend/src/scripts/init-first-admin.ts`). Souda signs up normally with that email, verifies it, sets
  his own password; the script refuses unless no admin exists, the Auth user exists + is verified, and the
  profile is a client. It can never create a second admin. No password is seeded anywhere.
- **Phone numbers:** validated + normalized server-side (`backend/src/utils/phone.ts`): Moroccan
  06/07/+212 → `+2126XXXXXXXX` / `+2127XXXXXXXX`; other valid E.164 accepted. Required for technicians
  and — since the 2026-12-10 audit fix (migration 010) — also required for clients. Unit-tested (17 cases, all pass — see below).
- **Email verification enforced server-side** in `requireAuth` (403 `EMAIL_NOT_VERIFIED`, with a
  re-check of Supabase Auth to avoid stale-flag lockout). Password recovery is Supabase Auth email only —
  the backend has NO reset-code endpoint and never issues on-screen codes.
- **Technician services (migration 008):** `services` table + RLS, `bio`/`specialties` on
  `technician_profiles`, `location_text` on `repair_requests`; endpoints `GET/POST /technicians/me/services`,
  `PATCH/DELETE /technicians/me/services/:id`, `GET /technicians/:id/services`. Rejected technicians who
  re-submit their profile return to `pending` for re-review.
- **New read endpoints:** `GET /technicians/public` (approved only, NO phone numbers, no auth),
  `GET /admin/requests`, `GET /requests/assigned`.
- **Admin user management:** `GET /auth/users/:id` returns full detail (profile + technician profile +
  last 5 verifications + wallet + services); user search matches name OR phone; admin cannot change
  their own status or role. Signup failure deletes the orphan Auth user (best effort) so the email can retry.
- **Rate limiting:** `express-rate-limit` on `POST /auth/signup|login|refresh` (30 / 15 min / IP → 429).
- **Verification (no live Supabase):** `npx tsc --noEmit` clean; `npm run build` succeeds; 84 routes
  counted from the built app; phone/validator unit test 17/17 pass; smoke test with dummy env: health 200,
  `/auth/me` 401, bad signup 400, **admin signup 400**, unknown route 404, `/admin/*` and
  `/requests/assigned` 401 without token, `GET /technicians/public` is NOT auth-gated (request timed out
  against the dummy Supabase host, as expected — it attempted the DB call); no-env start refuses (exit 1);
  `init-admin` with a wrong email refuses (exit 2) before any DB call; `dist/` removed.
- **Live test checklist:** `PHASE5-AUTH-TEST-CHECKLIST.md` (disposable accounts only, SQL proof per check).
  NOT run yet — needs migration 008 applied live + real keys.
- **Still missing from this phase:** frontend wiring (separate artifact edit — see the field mapping in
  the parent report); live Phase 5 auth tests; transactional email provider; RAG docs; GitHub push of
  this phase (approval only).

## What is done

### Supabase project — LIVE

- Project created by souda: `https://lxhwabtfnvazbmsqbqeh.supabase.co` (project `fixme`, FREE tier, org `mohamedejjoud-dev`).
- Steps 5 (API keys) and 6 (email) completed by souda. Secret key stored via the `custom.supabase` connector (bearer_header, host `lxhwabtfnvazbmsqbqeh.supabase.co`); connector doc at `workspace/custom-connectors/custom.supabase/CONNECTOR.md` with a ping helper. First REST verification read (`GET /rest/v1/`) timed out after 30s — credential storage is confirmed by the runtime, but the REST call is NOT yet proven.
- **Migrations 001–006 run successfully by souda in the live Supabase SQL Editor and verified**: 6 `platform_settings` rows, 17 tables, RLS `true` on every table, 5 functions (`charge_commission`, `approve_recharge`, `expire_offers`, `accept_offer`, `get_platform_setting`), indexes present.
- **Bug fixed during the run (2026-12-09)**: in `005`, `recharge_requests` is now created BEFORE `wallet_transactions` — the original order failed because `wallet_transactions` has a foreign key to `recharge_requests`, which did not exist yet. Do not revert that order.

### Supabase SQL migrations — `supabase/migrations/`

| File | Contents |
| --- | --- |
| `001_extensions_enums_profiles.sql` | PostGIS + pgcrypto, all enums, `profiles`, `platform_settings` (structure), `set_updated_at()` |
| `002_technicians_locations_verifications.sql` | `technician_profiles`, `technician_verifications` (append-only), `technician_locations` (one current row per technician) |
| `003_requests_images_offers.sql` | `repair_requests` (status-transition trigger + two-party completion guard), `request_images`, `offers` (24h expiry, one pending offer per technician per request) |
| `004_reviews_reports_chat_notifications.sql` | `reviews` (one per request, rating 1–5), `reports`, `conversations`, `messages`, `notifications` |
| `005_wallets_transactions_recharges_functions.sql` | `wallets` (balance ≥ 0, `commission_debt` ≥ 0), append-only `wallet_transactions`, `recharge_requests`, functions `charge_commission`, `approve_recharge`, `expire_offers`, `accept_offer`, `get_platform_setting` |
| `006_rls_indexes_admin_logs_settings.sql` | `admin_activity_logs`, all indexes (FKs, composite, PostGIS GIST), RLS on every table, `platform_settings` seed, Storage buckets (`request-images`, `recharge-proofs`, `avatars`) + policies |
| `007_nearby_search_function.sql` | **RUN LIVE 2026-12-09 and verified.** `search_nearby_technicians(lat, lng, radius_m, min_balance)` — PostGIS `ST_DWithin` / `ST_Distance`, eligibility (verified + online + wallet ≥ min + debt = 0) enforced in SQL, returns distance + review stats. Verification `select * from public.search_nearby_technicians(33.5731, -7.5898, 5000, 30)` returned Success, 0 rows — expected on an empty database. **Bug fixed during the run**: the original file set `search_path = public` only, hiding the `extensions` schema where Supabase installs PostGIS (error 42704 `type "geography" does not exist`); fixed to `search_path = public, extensions` with schema-qualified PostGIS calls. Do not revert that. The backend falls back to a bounding-box + haversine search if 007 has not been applied yet; run 007 in the SQL Editor for the production PostGIS path. |
| `008_technician_services_profile_fields.sql` | **RUN LIVE 2026-12-10 ~01:13 UTC by souda.** `services` table (technician_id, name, device_types, price_from, description, active) + RLS (owner manages own; approved technicians' services readable by signed-in users; admin reads all); `bio` + `specialties` columns on `technician_profiles`; `location_text` on `repair_requests`. Verification queries are at the bottom of the file. |
| `009_service_role_grants.sql` | **RUN LIVE 2026-12-10 ~02:55 UTC by souda.** Grants `service_role` full access to all tables/sequences/functions in `public` + default privileges for future objects. Fixed the live 42501 `permission denied for table technician_profiles` on `GET /technicians/public`. Does not change any RLS policy. |
| `010_client_location_device_categories.sql` | **NOT run live yet (created 2026-12-10).** `profiles.location` (geography Point) + `location_text` + `city`; `technician_profiles.service_area_km` + `service_area_text` + `custom_specialties`; `device_categories` (6 seeded) + `specialties` (21 seeded) + `technician_device_categories` + `technician_specialties` joins with RLS mirroring services; unique index `services (technician_id, lower(trim(name)))` (exact duplicates removed first, earliest kept). Run in the SQL Editor after 001–009; verification queries are at the bottom of the file. **Backend code using the new fields requires 010 applied — technician signup with categories/specialties fails (400) until then.** |

Run migrations in the Supabase SQL Editor in order 001 → 010. Verification queries are at the bottom of 006.

### Backend — `backend/` (all route modules implemented, 2026-12-09)

- Node.js + Express + TypeScript (`package.json`, `tsconfig.json`, strict mode), 75 routes under `/api/v1`.
- Folder structure: `config/`, `routes/`, `controllers/`, `services/`, `middleware/`, `validators/`, `db/`, `utils/`, `app.ts`, `server.ts`.
- `backend/.env.example` (backend secrets) and `frontend/.env.example` (anon key only) — no real secrets anywhere.
- Shared: `asyncHandler` (async errors reach the central handler), `notification.service` (best-effort in-app notifications), `adminLog.service` (append-only admin audit trail).

| Module | Routes | Implemented behaviour |
| --- | --- | --- |
| Auth | `POST /auth/signup|login|refresh|logout`, `GET /auth/me`, `POST /auth/complete-profile`, `PATCH /auth/me` | Supabase Auth signup/login via anon client (verification email sent by Supabase); backend creates the `profiles` row after signup. `complete-profile` is the idempotent path for users who signed up directly through Supabase Auth. **No webhook endpoint** — a webhook creating profiles from an unauthenticated call would be a privilege-escalation hole; documented in `auth.service.ts`. `/auth/me` syncs `email_verified` from Auth. |
| Users (admin) | `GET /auth/users`, `GET /auth/users/:id`, `PATCH /auth/users/:id/status` | List/filter profiles, suspend / ban / reactivate (logged). |
| Technicians | `GET /technicians/nearby`, `GET /technicians`, `GET/PUT /technicians/me`, `GET /technicians/me/eligibility`, `PUT /technicians/me/location|availability`, `GET /technicians/:id`, `GET /technicians/verification/pending`, `GET /technicians/:id/verifications`, `POST /technicians/:id/verify` | Profile upsert (phone + location required; starts `pending`); nearby search progressive radii 5→10→25→50 km, stops at first radius with ≥ configured min technicians, eligibility = verified + online + wallet ≥ min + debt = 0 (PostGIS function 007 primary, bounding-box + haversine fallback); location heartbeat upserts the single current-location row; admin approve/reject records `technician_verifications` append-only, creates a wallet row on approval, logs + notifies. |
| Repair requests | `POST /requests`, `GET /requests/mine|searchable|:id`, `PATCH /requests/:id`, `POST /requests/:id/publish|cancel|start|propose-completion|confirm-completion|complete|dispute|resolve-dispute`, `POST/GET /requests/:id/images` | Full status machine mirroring the DB trigger; searchable list restricted to eligible technicians (403 + reasons otherwise); two-party completion: technician proposes final price (+ own confirmation) → client confirms → status `completed` and `charge_commission()` called exactly once (idempotent; `POST /complete` retries safely). Dispute charges no commission. Images: metadata rows + backend-signed URLs from the private bucket. |
| Offers | `POST /requests/:id/offers`, `GET /requests/:id/offers`, `POST /requests/:id/offers/accept`, `GET /offers/mine`, `POST /offers/:id/withdraw`, `POST /offers/expire` | Create only on `searching`/`offers_received` and only if eligible; expiry = now + `offer_expiry_hours` (24h); duplicate pending offer → 409 (unique partial index); first offer moves request to `offers_received`; accept delegates to `accept_offer()` (one transaction: chosen accepted, others rejected, request `offer_accepted`, conversation created); expiry runs automatically before offer reads/accept. |
| Wallet + recharge | `GET /wallet/me`, `GET /wallet/me/transactions`, `POST/GET /wallet/me/recharges`, `GET /wallet/technicians/:id`, `GET /wallet/recharges`, `POST /wallet/recharges/:id/approve|reject`, `GET /wallet/recharges/:id/proof` | Balances never edited directly — only via `charge_commission()` / `approve_recharge()`; recharge (Cash / Bank Transfer, ≥ `min_recharge_dh`, optional reference/proof) is admin-approved after manual verification, settles debt first; reject credits nothing; proof via backend-signed URL. |
| Reviews | `POST /reviews/requests/:requestId`, `GET /reviews/technicians/:technicianId`, `GET /reviews/mine` | One review per completed repair (unique on `request_id` → 409 on duplicate), owning client only, rating 1–5, technician average over all reviews. |
| Reports | `POST /reports`, `GET /reports/mine`, `GET /reports` (admin), `POST /reports/:id/decide` (admin) | Client reports a technician; admin decision recorded with `admin_decision` / `decided_by` / `decided_at`, logged + reporter notified. |
| Chat | `POST /chat/requests/:requestId`, `GET /chat`, `GET/POST /chat/:id/messages`, `POST /chat/:id/read` | One conversation per request (client + accepted technician only, opens after an offer is accepted); realtime delivery is via Supabase Realtime subscriptions on the frontend; this is the REST side (history, send, read receipts). |
| Notifications | `GET /notifications`, `GET /notifications/unread-count`, `POST /notifications/:id/read`, `POST /notifications/read-all` | In-app notifications, created best-effort by the other services on offers, acceptance, status changes, verification, recharge and review events. |
| Admin | `GET /admin/dashboard`, `GET/PATCH /admin/settings`, `GET /admin/debtors`, `GET /admin/logs`, `GET /admin/reports` | Dashboard counts (users by role, requests by status, pending verifications/recharges, open reports, total commission debt); settings PATCH with validation ranges (min technicians 1–10, radii strictly increasing, commission 0–0.20, min recharge ≥ 30, expiry 1–168h), old/new values logged, 60s cache invalidated; debtors with per-repair commission breakdown. |
| AI / Fixpert | `POST /ai/assist` | Skeleton only, unchanged: returns "not configured" until the RAG API documentation arrives. No endpoint invented. |

### Frontend

- `frontend/` contains only `.env.example` for now. The existing React frontend is **not** copied or modified; migration into `frontend/` and the `api.ts` REST swap happen in a later Phase 4 step, with the live site kept as the design reference until verified.

### Verification performed (2026-12-09, this step)

- `npx tsc --noEmit`: clean (0 errors) after implementing all modules.
- `npm run build`: succeeds; route inventory from the built app lists **75 routes** under `/api/v1`.
- Smoke test with dummy env (`SUPABASE_URL=https://dummy.supabase.co`, dummy keys, port 4001/4003): `GET /api/v1/health` → 200 `{"status":"ok","service":"fixme-backend","version":"0.1.0"}`; `GET /auth/me` without token → 401; `GET /admin/dashboard` without token → 401; unknown route → 404; `POST /auth/signup` with invalid body → 400 `VALIDATION_ERROR`; `GET /technicians/nearby` with an invalid token → 401 `Invalid or expired token`. Test servers stopped, ports confirmed closed, `dist/` removed after each build.
- Server with NO env: refuses to start, exit code 1, Zod error listing the missing `SUPABASE_URL` / `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` — intended.
- **NOT verified against the live database**: no request in this step contacted the live Supabase project (per task rules). Authenticated end-to-end flows (signup → verify → request → offer → accept → complete → commission) still need testing against the live project with real keys.

## What is still missing

1. **Backend `.env` with real keys — IN PROGRESS on souda's machine (2026-12-09 12:35 UTC).** `cd backend && cp .env.example .env`, fill in the live project URL / anon key / service-role key (secure vault only, never chat). Then `npm install && npm run dev` and test `GET /api/v1/health` against the live project. Awaiting souda's health-check result.
3. **Live end-to-end test** — with real keys, run the Phase 5 scenarios against the live database: signup + email verification, technician registration + admin verification, request creation, nearby search (incl. radius expansion + admin-configurable threshold), offer submission/expiry 24h, client acceptance closing other offers, two-party completion + 5% commission, commission-debt growth via multiple already-accepted repairs, wallet below 30 DH blocking new requests while existing continue, admin recharge approval (Cash/Bank Transfer, debt settled first), realtime chat/notifications, unauthorized-access cases (wrong role, wrong owner, ineligible technician).
4. **Transactional email provider** — not chosen yet. Supabase Auth handles verification / password-recovery emails. Important status/account emails need a provider (e.g. Resend via SMTP/API); `EMAIL_*` placeholders are in `backend/.env.example`. Note: in-app notifications are implemented; emails are not sent by the backend yet.
5. **RAG API documentation** — external API still in development. No endpoint, request or response format has been invented; `ai.service.ts` calls nothing until the docs arrive.
6. **GitHub push — DONE 2026-12-09 with souda's approval.** Commit `bc0cab6f50b18a2b58e92dbdf0c681d687126c87` "Add FixMe backend (Node/Express + Supabase) and migrations 001-007" to private repo `mohamedejjoud-dev/Fixme` (https://github.com/mohamedejjoud-dev/Fixme/commit/bc0cab6f50b18a2b58e92dbdf0c681d687126c87): 63 text files — `backend/`, `supabase/migrations/` 001–007, `frontend/.env.example`, `SETUP-STATUS.md`. No secrets, no `node_modules`/`dist`/`.env`. Verified by re-reading `backend/` on GitHub after the push. Repo layout is `client/` + `server/` (original site) alongside new `backend/` + `supabase/`. Next push: frontend migration + any backend fixes from Phase 5 testing.
7. **Frontend migration** — bring the existing React frontend into `frontend/`, swap `api.ts` to the REST client, add auth context, protected routes, role guards, skeletons + loading/error/empty states. Live artifact stays the design reference until verified.
8. **First admin account** — there is no seed admin in code (by design). The first admin is
   `mohamedjoud257@gmail.com`: souda signs up normally with that email, verifies it, sets his own
   password, then runs `npm run init-admin -- mohamedjoud257@gmail.com` (backend dir, real `.env`).
   The script refuses unless no admin exists, the Auth user exists + is verified, and the profile is a
   client; it can never create a second admin. Further admins: an existing admin uses
   `PATCH /auth/users/:id/role`. Full procedure in `backend/src/scripts/init-first-admin.ts` and
   `PHASE5-AUTH-TEST-CHECKLIST.md` §0.

## Exact next steps

1. ~~Run migration 007 in the live Supabase SQL Editor~~ — done 2026-12-09, verified 0 rows on empty DB (see table above).
2. `git pull origin main` on souda's machine, `cd backend && npm install && cp .env.example .env` (fill in live keys from the secure vault), `npm run dev`, check `GET /api/v1/health` — souda is doing this now; awaiting his result.
3. Run the live end-to-end Phase 5 test scenarios listed in item 3 above; fix any failures (expect the embedded-join FK names in `technicians.service.ts` / `admin.service.ts` to be the first thing to check if a list endpoint errors — they use Postgres' default `<table>_<column>_fkey` constraint names).
4. Choose the transactional email provider; wire `EMAIL_*` and implement status/account emails.
5. Migrate the existing React frontend into `frontend/`, swap `api.ts` to the REST client, add skeletons + loading/error/empty states.
6. Push frontend migration + any backend fixes from Phase 5 testing to the private GitHub repo when ready (backend + migrations 001–007 already pushed, commit `bc0cab6f`); deploy frontend/backend on the free tiers.

## Architecture questions hit during this step

- **None that changed a business rule.** Implementation notes:
  - The `recharge_requests.amount` check constraint is a hard floor of 30 DH; if an admin later raises `min_recharge_dh` above 30, the backend validates against the setting (the DB check is the floor, not the setting).
  - Storage policies let technicians read request images only via backend-signed URLs, because a Storage policy cannot express "technician assigned to this request" — documented in migration 006.
  - Profile creation: no Auth webhook endpoint was added (see Auth row above); signup + `complete-profile` cover it.
  - `POST /requests/:id/complete` is restricted to the owning client or the accepted technician (checked in `requests.service.ts`), so a bystander technician cannot trigger a commission charge.
  - Nearby search: migration 007 function is the PostGIS path; the JS bounding-box + haversine fallback exists only so the backend works before 007 is applied. Eligibility filters and radius-expansion rules are identical in both paths.
  - Realtime: chat messages and notifications are stored via REST; live delivery uses Supabase Realtime channels subscribed by the frontend (no backend Realtime publisher was needed — Supabase broadcasts the table changes).
