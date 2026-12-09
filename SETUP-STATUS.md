# FixMe Backend + Supabase — Setup Status

Phase 4, Steps 1–6 (backend route modules implemented). Updated: 2026-12-09.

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
| `007_nearby_search_function.sql` | **NEW, NOT RUN YET in live Supabase.** `search_nearby_technicians(lat, lng, radius_m, min_balance)` — PostGIS `ST_DWithin` / `ST_Distance`, eligibility (verified + online + wallet ≥ min + debt = 0) enforced in SQL, returns distance + review stats. The backend falls back to a bounding-box + haversine search if 007 has not been applied yet; run 007 in the SQL Editor for the production PostGIS path. |

Run migrations in the Supabase SQL Editor in order 001 → 007. Verification queries are at the bottom of 006.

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

1. **Migration 007** — run `supabase/migrations/007_nearby_search_function.sql` in the live Supabase SQL Editor (after 001–006). Backend works without it via the fallback, but the PostGIS path needs it.
2. **Backend `.env` with real keys** — `cd backend && cp .env.example .env`, fill in the live project URL / anon key / service-role key (secure vault only, never chat). Then `npm run dev` and test `GET /api/v1/health` against the live project.
3. **Live end-to-end test** — with real keys, run the Phase 5 scenarios against the live database: signup + email verification, technician registration + admin verification, request creation, nearby search (incl. radius expansion + admin-configurable threshold), offer submission/expiry 24h, client acceptance closing other offers, two-party completion + 5% commission, commission-debt growth via multiple already-accepted repairs, wallet below 30 DH blocking new requests while existing continue, admin recharge approval (Cash/Bank Transfer, debt settled first), realtime chat/notifications, unauthorized-access cases (wrong role, wrong owner, ineligible technician).
4. **Transactional email provider** — not chosen yet. Supabase Auth handles verification / password-recovery emails. Important status/account emails need a provider (e.g. Resend via SMTP/API); `EMAIL_*` placeholders are in `backend/.env.example`. Note: in-app notifications are implemented; emails are not sent by the backend yet.
5. **RAG API documentation** — external API still in development. No endpoint, request or response format has been invented; `ai.service.ts` calls nothing until the docs arrive.
6. **GitHub push** — deliberately NOT done. When ready, the contents of `backend-build/` map to the standalone repo as `backend/`, `supabase/` (migrations) and `frontend/`. Verify the repo folder structure first (souda's zip push used a `fixme/` folder; root layout was never verified).
7. **Frontend migration** — bring the existing React frontend into `frontend/`, swap `api.ts` to the REST client, add auth context, protected routes, role guards, skeletons + loading/error/empty states. Live artifact stays the design reference until verified.
8. **First admin account** — there is no seed admin in code (by design). The first admin must be created by signing up a user in Supabase Auth and setting `profiles.role = 'admin'` directly in the Supabase dashboard/SQL, after which that admin can verify technicians and approve recharges.

## Exact next steps

1. Run migration 007 in the live Supabase SQL Editor; verify with the query at the bottom of 007 (0 rows on an empty database is expected).
2. `cd backend && npm install && cp .env.example .env` (fill in live keys from the secure vault), `npm run dev`, check `GET /api/v1/health`.
3. Run the live end-to-end Phase 5 test scenarios listed in item 3 above; fix any failures (expect the embedded-join FK names in `technicians.service.ts` / `admin.service.ts` to be the first thing to check if a list endpoint errors — they use Postgres' default `<table>_<column>_fkey` constraint names).
4. Choose the transactional email provider; wire `EMAIL_*` and implement status/account emails.
5. Migrate the existing React frontend into `frontend/`, swap `api.ts` to the REST client, add skeletons + loading/error/empty states.
6. Push `backend-build/` to the private GitHub repo when souda approves; deploy frontend/backend on the free tiers.

## Architecture questions hit during this step

- **None that changed a business rule.** Implementation notes:
  - The `recharge_requests.amount` check constraint is a hard floor of 30 DH; if an admin later raises `min_recharge_dh` above 30, the backend validates against the setting (the DB check is the floor, not the setting).
  - Storage policies let technicians read request images only via backend-signed URLs, because a Storage policy cannot express "technician assigned to this request" — documented in migration 006.
  - Profile creation: no Auth webhook endpoint was added (see Auth row above); signup + `complete-profile` cover it.
  - `POST /requests/:id/complete` is restricted to the owning client or the accepted technician (checked in `requests.service.ts`), so a bystander technician cannot trigger a commission charge.
  - Nearby search: migration 007 function is the PostGIS path; the JS bounding-box + haversine fallback exists only so the backend works before 007 is applied. Eligibility filters and radius-expansion rules are identical in both paths.
  - Realtime: chat messages and notifications are stored via REST; live delivery uses Supabase Realtime channels subscribed by the frontend (no backend Realtime publisher was needed — Supabase broadcasts the table changes).
