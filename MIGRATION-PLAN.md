# FixMe — Frontend Migration Plan: demo data layer → Supabase backend

**Date:** 2026-12-09
**Status:** PLAN ONLY — read-only inspection. No code changed, no artifact edited, no push made.

## Status update — Auth & Account Management backend phase (2026-12-09, 22:34 UTC)

The backend half of the auth phase is now IMPLEMENTED (backend only — **not live-tested yet**,
frontend not wired yet). Route count is now **84** (was 75). Migration **008** added, not run live yet.

- **§5.1 (R1) FIXED:** public signup accepts only `client`/`technician` (validator + service);
  `complete-profile` clamps `admin` → `client`. Rate limiting added on `POST /auth/signup|login|refresh`.
- **D4 RESOLVED (option A):** Services screen kept — migration 008 adds the `services` table + endpoints,
  plus `bio`/`specialties` on `technician_profiles` and `location_text` on `repair_requests` (D13, option: keep text).
- **D5 RESOLVED:** `GET /technicians/public` added (approved only, no phone numbers, no auth).
- **D6 RESOLVED:** `GET /admin/requests` and `GET /requests/assigned` added.
- **D7 ANSWERED:** first Super Admin email is `mohamedjoud257@gmail.com` — secure init via
  `npm run init-admin -- mohamedjoud257@gmail.com` (see `backend/src/scripts/init-first-admin.ts`).
  No password seeded; the admin sets their own password via normal signup + email verification.
- **Phone:** Moroccan numbers validated + normalized server-side to `+2126/7XXXXXXXX` (`src/utils/phone.ts`).
- **Email verification enforced server-side** in `requireAuth` (403 `EMAIL_NOT_VERIFIED`); password
  recovery remains Supabase Auth email only — no reset-code endpoint exists in the backend.
- **Admin detail:** `GET /auth/users/:id` returns profile + technician profile + last 5 verifications +
  wallet + services; search matches name or phone; admin cannot change own status/role.
- **Still open from §8:** D1 (backend host), D2 (frontend host), D3 (transactional email provider),
  D8 (demo data abandoned at cutover), D9 (chat/notifications UI), D10 (Fixpert fallback), D11 (cutover),
  D12 (publishable key via secure vault).
- **Live test checklist:** `PHASE5-AUTH-TEST-CHECKLIST.md` (disposable accounts only, SQL proof per check).
- **Verification so far (no live Supabase):** `tsc --noEmit` clean, `npm run build` ok, 84 routes,
  phone/validator unit test 17/17, dummy-env smoke test (health 200, admin signup 400, unauthenticated 401,
  unknown 404, no-env start refuses, init-admin wrong-email refuses). Nothing here is claimed live-tested.

## Status update — Audit fixes, migration 010 (2026-12-10, backend only — NOT run live yet)

Route count is now **85** (was 84). Migration **010** created, not run live yet — run in the Supabase SQL Editor after 009.

- **HIGH bug fixed:** re-signup with an existing email could delete the pre-existing Auth user via orphan cleanup. `signup()` now returns 409 `ACCOUNT_EXISTS` (generic message, nothing deleted) when the profiles row exists or the Auth user predates the call; cleanup only runs for accounts this call created. Guard unit-tested.
- **Client phone now REQUIRED** at signup (was optional); client location added — `profiles.location` (geography Point) + `location_text` + `city`, accepted as `clientLocation` in signup and in `PATCH /auth/me` (lat/lng pair validation).
- **Structured taxonomy:** `device_categories` (6 seeded) + `specialties` (21 seeded) + `technician_device_categories` + `technician_specialties` joins (RLS mirrors services). Signup/`PUT /technicians/me` accept `deviceCategories` (slugs), `specialties` (array; legacy string still accepted), `customSpecialties`; unknown specialty names go to `custom_specialties` instead of failing. New public route `GET /technicians/device-categories` (no auth) serves the registration form. Legacy `specialties` text column kept as a comma-joined copy.
- **Technician service area:** `service_area_km` (>= 0) + `service_area_text` on `technician_profiles`; `city` now REQUIRED for technicians at signup.
- **Services duplicate race closed:** unique index `services (technician_id, lower(trim(name)))` (exact duplicates removed first, earliest kept).
- **complete-profile:** creates the missing `technician_profiles` row (pending/offline) for technicians when a phone is available — no more role-only technicians with nothing to approve.
- **Verification guard:** `decideVerification` only accepts a `pending` technician; otherwise 409 `INVALID_VERIFICATION_STATE`.
- **Tests:** `backend/tests/validators.test.ts` — 23/23 pass (`npm test`). Verification (no live Supabase): `tsc --noEmit` clean, `npm run build` ok, 85 routes, dummy-env smoke test (health 200, `/auth/me` 401, client-no-phone 400, bad-location 400, technician-no-city 400, admin-role 400, unknown 404), grep clean for secrets.
- **Still to verify live (after 010 is applied):** migration 010 SQL on the real project; signup persistence of client location / categories / specialties; the 409 guard against a real duplicate email; `GET /technicians/device-categories` against real data. Frontend work for the new fields (map picker, category/specialty selectors) is a separate artifact edit — NOT done here.

## Status update — Signup persists technician profile + services (2026-12-09, 22:56 UTC)

Fix for the frontend builder's audit finding: technician location/services collected at signup were only
saved as a local draft for first-login submission, because signup returned no session and unverified users
cannot call `PUT /technicians/me`. `POST /auth/signup` now accepts `technicianProfile` + `services` (max 10)
for `role:"technician"` only and persists the `technician_profiles` row (`pending`/`offline`), the
`technician_locations` row, and the service rows in the signup flow. Phone and GPS are required for
technicians (pre-existing registration rule, frontend `errGpsRequired`); clients sending either field get
400. On failure the Auth user is deleted and FK cascades remove the profile + technician rows. `POST
/technicians/me/services` is now idempotent by service name (trim + case-insensitive), so signup retries
and the first-login draft submission cannot create duplicates. No new routes (still 84), no new migration.
Frontend change still needed: send `technicianProfile` + `services` in the signup payload and drop the
local draft for new signups. Checklist §2 updated with the new live test + SQL proof queries.
**Author:** inspection subagent (parent agent to present to souda for approval before any implementation)
**Sources inspected (all read, none modified):**
- Backend: `backend-build/backend/` — `src/routes/*.ts`, `src/services/*.ts`, `src/controllers/*.ts`, `src/validators/*.ts`, `src/middleware/auth.ts`, `src/config/env.ts`, `src/config/supabase.ts`, `src/app.ts`, `src/server.ts`, `backend/.env.example`, `frontend/.env.example`, `backend/README.md`, `backend-build/SETUP-STATUS.md`
- Migrations: `backend-build/supabase/migrations/001–007` (all run live and verified 2026-12-09)
- Frontend (live web artifact source): `~/workspace/ts-spaces/fixme/` — `client/src/api.ts` (20 lines), `client/src/App.tsx` (3,290 lines), `client/src/fixpert.tsx` (271 lines), `client/src/flythrough.tsx` (81 lines), `client/src/i18n.tsx` (1,553 lines), `client/src/theme.css` (1,027 lines), `client/src/main.tsx` (32 lines), `server/src/actions.ts` (1,027 lines), `server/src/schema.ts` (118 lines), `drizzle/` migrations 0001–0005
- Live state as of 2026-12-09: Supabase project `https://lxhwabtfnvazbmsqbqeh.supabase.co`, migrations 001–007 run and verified; backend health check passed live on souda's machine (`GET http://localhost:4000/api/v1/health` → `{"status":"ok","service":"fixme-backend","version":"0.1.0"}`); backend pushed to GitHub commit `bc0cab6` (63 files, `backend/` + `supabase/migrations/001–007` + `frontend/.env.example` + `SETUP-STATUS.md`).

**One-line summary:** the website today is a single-page React app whose *entire* data layer is one bulk `getState` call to a local SQLite demo backend (`server/src/actions.ts`, 24 actions). The new backend is a real Express + TypeScript REST API (75 routes under `/api/v1`) on Supabase Postgres with Supabase Auth. The migration is therefore **not a re-skin**: it replaces the data layer, the auth system, the session/token model, the ID type (integer → UUID), the role name (`customer` → `client`), the request status machine, and the hosting model — while keeping every pixel of the UI, the i18n dictionaries, the theme tokens, the fly-through, and the Fixpert falcon untouched.

---

## 1. Existing functionality — what the website does today

### 1.1 Architecture today (the thing being replaced)

| Layer | Today | Evidence |
|---|---|---|
| Frontend | React 19 + TypeScript, single `App.tsx` (3,290 lines), in-memory routing (`type Route = { name: string; requestId?: number; techId?: number }`, 23 route names in `ROUTE_NAMES`) | `client/src/App.tsx:37-52` |
| Data fetching | Exactly **one** query: `useQuery({ queryKey: ["state", userId, token], queryFn: () => api.getState(...) })`; every mutation goes through `useAct`, which invalidates `["state"]` afterwards | `App.tsx:2860` (approx.), `App.tsx:208-215` |
| API client | `client/src/api.ts` (20 lines): `createActionClient<typeof Actions>()` from `@hatch/space-sdk/client` — a typed RPC proxy POSTing `{action, args}` to `./actions` | `client/src/api.ts` |
| Server | `server/src/actions.ts` (1,027 lines): 24 actions against a local SQLite database (Drizzle), with `hashPassword` (a trivial non-salted hash, `actions.ts:17`), deterministic session tokens `fixme-session:<id>:<hash>` (`actions.ts:67`), stored in `localStorage` keys `fixme-token` + `fixme-user-id` | `server/src/actions.ts`, `App.tsx:2849-2853` |
| Demo data | Seeded once by `seedDemoData` when the users table is empty: 12 users (1 admin Alex Rivera, 4 customers, 7 technicians, 5 verified), 13 requests, 12 quotes, 11 services, 4 reviews, 2 reports; wallets 0, wallet transactions 0 (reported 2026-12-09, not re-queried here per the artifact house rules) | `server/src/actions.ts:294-383` |
| Hosting | Muse web-artifact (TypeScript space runtime, `space.json`, entry `client/dist/index.html`); **not** a standalone Vite app — it depends on `@hatch/space-sdk` (see §4.7) | `space.json`, `client/src/main.tsx` |

### 1.2 What each role can do today

**Visitor (not signed in)**
- Landing page: hero (full-bleed exploded-smartphone, headline "Broken Device? Let's Fix It.", CTAs "Find a Technician" / "Try AI Diagnosis"), How FixMe works (4 ruled steps), Fixpert section, For customers / For technicians columns, 3 featured technicians, FAQ (3 questions), footer. Navbar: logo alone + language selector + theme toggle + Log in + Get started. No navbar links, no category ticker.
- Fixpert on landing (gated: click → "log in for AI" toast → login page).
- Language picker EN/FR/AR, theme toggle (900 ms circular reveal, View Transition API + cross-fade fallback, reduced-motion instant, double-press guard, `fixme-theme` persistence).
- 3D Phone Components Fly-Through on public routes only (landing ↔ login/signup/forgot), 620 ms desktop / 540 ms mobile, straight forward, reverse on return home, reduced-motion instant.

**Customer (role string in the demo: `customer`)**
- Dashboard (`CustomerHome`): greeting, quotes waiting, request list with statuses, recent activity.
- AI assistant (`Assistant`): chat with Fixpert, `assistantChat` returns reply, possible causes, follow-up questions, cautious price estimate, `requestDraft`, `deviceGuess`; replies in the selected language; "use draft as request" button for customers.
- New request (`NewRequest`): category chips (Phone/Laptop/Tablet/Console/Audio/Wearable/Other), brand/model/title (min 4)/description (min 10)/location, optional photo (base64, ≤ 6 MB, image/*).
- Technicians (`Technicians`): `MapViewer` map (420 px, numbered pins, geolocation distance), search, verified-only filter, technician detail with services + reviews + average rating.
- Compare quotes (`Compare`): per-request offer list, Fixpert estimate range ("guide only"), LOWEST PRICE / FASTEST / BEST RATED badges, Accept button.
- My requests (`MyRequests`) + Request detail (`RequestDetail`): 5-step timeline (Sent → Offers → Accepted → In progress → Completed), cancel, review form (only owner + completed + accepted technician + no existing review), report form.
- Profile (`ProfileForm`): name/phone/location/bio/specialties, profile-photo upload/preview/remove.

**Technician (role `technician`)**
- Dashboard (`TechHome`), Incoming requests (`Incoming`), My quotes (`MyQuotes`), Repairs (`Repairs`), Services (`Services`: create/edit/delete own services — name, device types, price-from, description, active flag), Reviews (`TechReviews`), Wallet (`TechWallet`), Profile.
- Quote form (`QuoteForm`): price, ETA days, includes, message; withdraw own pending quote (server rejects duplicates).
- Update repair (`updateRepair`): change status + final price; on `completed` with a final price the demo charges 5% commission once (guarded by an existing-transaction check, `actions.ts:114-30`).
- Wallet (`WalletSummary` / `TechWallet` / `AdminWallet`): **this is the duplicated local wallet added by the 2026-12-09 builder edit** — local SQLite `wallets` / `wallet_transactions` / `recharge_requests` tables (`server/src/schema.ts`, drizzle `0005_add_technician_wallets.sql`), balance, commission debt, recharge requests (Cash/Bank Transfer, reference number), admin approve/reject. It is **not** connected to Supabase and must be removed (see §6).

**Admin (role `admin`)**
- Dashboard (`AdminHome`): 4 stat cards, requests-by-status chart, recent activity, open-reports banner. Users (`AdminUsers`): search, role filter, suspend/reactivate (not self). Verification (`AdminVerification`): technicians unverified-first, Verify/Revoke. Requests & Reports (`AdminRequests`): status filters, reported issues, Mark resolved. Statistics (`AdminStats`): averages, acceptance rate, reviews, charts. Wallet (`AdminWallet`): all technicians' wallets, recharge approvals. Assistant (`Assistant`): Fixpert reachable from admin (added 2026-12-09). Profile.
- **No admin signup**: signup role enum is `customer | technician` only (`App.tsx:875`); the only admin is the seeded Alex Rivera account.

**Fixpert (all roles that can reach it)**
- `client/src/fixpert.tsx` (271 lines): layered realistic falcon (body/head/inner/outer wings as separate `.webp` assets), continuous wing-flap with lagging outer sections, body rise/sink synced to wingbeat, head counter-movement, tail riding with body; **scroll-linked travel** — outer wrapper `position:absolute` on the right (`right: 25px` desktop / `right: 14px` mobile in earlier verification), vertical position driven from scroll with smooth interpolation, no fixed positioning, no horizontal wandering. After the 2026-12-09 fix it travels in a reserved right lane; the app shell reserves right padding for it on non-technician roles (`App.tsx:397,426-430`).

**Languages, themes, motion**
- `client/src/i18n.tsx` (1,553 lines): full EN/FR/AR dictionaries, `Lang = "en" | "fr" | "ar"`, `fixme-lang` persistence, browser-language first visit, `dir=rtl` + IBM Plex Sans Arabic for Arabic, selector in landing/auth/sidebar/drawer.
- `client/src/theme.css` (1,027 lines): Cream `#FCFAEF` / Vibrant Orange `#FF6700` / Warm Beige `#DDBD8D` / Deep Forest `#0C5446`, layered dark mode (forest-charcoal, deep forest, muted olive, antique gold, warm cream), pill button system, ghost FixMe typography, editorial auth design.
- `client/src/flythrough.tsx` (81 lines): fly-through transition (see §1.2 visitor).
- Scroll animations: varied per element, Intersection Observer, `prefers-reduced-motion` respected.
- **Loading/empty/error states — correction to the brief:** there are **no skeleton components** in the current code (`Skeleton` occurs 0 times in `App.tsx`). Loading is a single full-screen spinner while `getState` is pending (`App.tsx:193-195`); empty states use the `Empty` component; errors surface via toasts and inline form errors. The approved architecture requires *new* skeleton components matching the real layouts (technician/offer/request cards, dashboard stats, profile, wallet, notifications, table rows, chat messages) — they must be **built**, not preserved. This is a Phase 1 deliverable, not a carry-over.

---

## 2. Existing API endpoints — full inventory (75 routes, `/api/v1`)

Base: `VITE_API_URL` (dev `http://localhost:4000/api/v1`). Auth: `Authorization: Bearer <Supabase Auth JWT>` on every route except `GET /health` and the four public auth routes. Roles are loaded from `profiles` by the backend (`middleware/auth.ts: requireAuth` → Supabase `auth.getUser(token)` → profile role + `account_status`; never trusted from the client). Error shape everywhere: `{ error: { code, message } }`; 404 is `{ error: { code: "NOT_FOUND", ... } }`. List endpoints return `{ data, pagination: { page, limit, total, totalPages } }` (default page 1, limit 20, max 100).

### 2.1 Health — `src/routes/health.routes.ts`
| Method + path | Auth | Purpose |
|---|---|---|
| `GET /health` | public | Liveness: `{"status":"ok","service":"fixme-backend","version":"0.1.0","timestamp":...}`. Verified live 2026-12-09. |

### 2.2 Auth + users — `src/routes/auth.routes.ts`
| Method + path | Auth | Purpose | Replaces demo action |
|---|---|---|---|
| `POST /auth/signup` | public | Supabase Auth signup (anon client, verification email from Supabase) + creates `profiles` row (service role). Body: `{email, password, fullName, role, phone?}`. Returns `{session, userId}` (session null until email confirmed). | `signup` (but role enum differs: backend `client/technician/admin` vs demo `customer/technician`; see §5.1) |
| `POST /auth/login` | public | Supabase `signInWithPassword`. Returns `{session}`. | `login` |
| `POST /auth/refresh` | public | `{refreshToken}` → new session. | — (new; demo had no refresh) |
| `POST /auth/logout` | public | Supabase sign-out. Returns `{message}`. | — (demo logout was client-side only) |
| `GET /auth/me` | auth | Own profile; syncs `email_verified` from Auth. | part of `getState` (`me`) |
| `POST /auth/complete-profile` | auth | Idempotent profile creation for users who signed up directly through Supabase Auth. `{fullName, role?, phone?}`. **No webhook endpoint exists by design** (documented in `auth.service.ts`: an unauthenticated webhook creating profiles would be a privilege-escalation hole). | — (new) |
| `PATCH /auth/me` | auth | `{fullName?, phone?, avatarUrl?}`. | `updateProfile` (partial) + `setProfilePhoto` (URL only — see §5.3) |
| `GET /auth/users` | admin | List/filter profiles (`role`, `accountStatus`, `search`, pagination). | part of `getState` (admin view) |
| `GET /auth/users/:id` | admin | One profile. | part of `getState` |
| `PATCH /auth/users/:id/status` | admin | `{accountStatus: active\|suspended\|banned}`; logged. | `adminSetSuspended` |

**No backend endpoint exists for password recovery** — it is Supabase Auth directly from the frontend (`supabase.auth.resetPasswordForEmail` → email link → `supabase.auth.updateUser`). See §4.1.

### 2.3 Technicians — `src/routes/technicians.routes.ts`
| Method + path | Auth | Purpose | Replaces demo action |
|---|---|---|---|
| `GET /technicians/nearby?latitude&longitude` | auth (any role) | Progressive radii 5→10→25→50 km (from `platform_settings`), stops at first radius with ≥ `nearby_min_technicians` (default 3). Eligibility: verified + online + wallet ≥ min + debt = 0. Primary path: PostGIS `search_nearby_technicians()` (migration 007); fallback: bounding-box + haversine (identical rules). Returns `{radiusKm, minTechnicians, technicians[]}` with `distance_km`, rating avg/count. | part of `getState` + client-side distance in `Technicians` |
| `GET /technicians` | auth | Approved-technician listing (filters: `verificationStatus`, `city`, `availability`, pagination). | part of `getState` (landing + `Technicians`) |
| `GET /technicians/me` | technician | Own technician profile. | part of `getState` |
| `PUT /technicians/me` | technician | Upsert profile. **Phone + location required; starts `pending`.** | `updateProfile` (technician fields) + part of `signup` |
| `GET /technicians/me/eligibility` | technician | `{eligible, reasons[], wallet:{balance, commission_debt}}`. | — (new; use for Incoming gating + wallet banner) |
| `PUT /technicians/me/location` | technician | `{latitude, longitude, accuracyMeters?, isOnline?}` — upserts the single current-location row (heartbeat). | — (new; demo stored lat/lng on the user row) |
| `PUT /technicians/me/availability` | technician | `{availability: online\|offline\|busy}`. | — (new) |
| `GET /technicians/verification/pending` | admin | Verification queue. | part of `getState` (admin view) |
| `GET /technicians/:id` | auth | One technician (profile + rating stats). | part of `getState` |
| `GET /technicians/:id/verifications` | admin | Append-only verification history. | — (new) |
| `POST /technicians/:id/verify` | admin | `{decision: approved\|rejected, reason?, visitNotes?}`; records `technician_verifications`, creates wallet row on approval, logs + notifies. | `adminSetVerified` |

### 2.4 Repair requests — `src/routes/requests.routes.ts`
Status machine (service + DB trigger, `requests.service.ts:27-33`): `pending → searching → offers_received → offer_accepted → in_progress → completed → disputed` (with `cancelled` from pending/searching/offers_received/offer_accepted/in_progress/disputed; `completed → disputed`; `disputed → in_progress|cancelled`). Demo had only `pending, offers_received, accepted, in_progress, completed, cancelled` — see mapping in §4.3.

| Method + path | Auth | Purpose | Replaces demo action |
|---|---|---|---|
| `POST /requests` | client | Create. Body: `{deviceType, deviceModel?, problemDescription (≥10), latitude?, longitude?}`. Creates status `pending`. | `createRequest` (but demo created it directly quotable; backend needs `publish` next) |
| `GET /requests/mine` | client | Own requests (`status` filter, pagination). | part of `getState` |
| `GET /requests/searchable` | technician | Requests in `searching`/`offers_received`, eligibility-gated (403 + reasons otherwise). | part of `getState` (Incoming) |
| `GET /requests/:id` | auth (owner/involved/admin) | One request. | part of `getState` |
| `PATCH /requests/:id` | client | `{deviceModel?, problemDescription?}`; only in `pending`/`searching`. | — (new; demo had no edit) |
| `POST /requests/:id/publish` | client | `pending → searching` (makes it visible to technicians). | — (new step; see §4.3) |
| `POST /requests/:id/cancel` | auth (owner/admin) | → `cancelled`. | `cancelRequest` |
| `POST /requests/:id/start` | technician | `offer_accepted → in_progress` (assigned technician). | part of `updateRepair` |
| `POST /requests/:id/propose-completion` | technician | `{finalPrice}`; records technician confirmation; stays `in_progress`. | part of `updateRepair` |
| `POST /requests/:id/confirm-completion` | client | Client confirms final price → `completed` + `charge_commission()` exactly once (idempotent). | part of `updateRepair` |
| `POST /requests/:id/complete` | auth (owner or accepted technician) | Direct completion; safe to retry (commission function idempotent). | part of `updateRepair` |
| `POST /requests/:id/dispute` | auth | → `disputed`; no commission. | — (new) |
| `POST /requests/:id/resolve-dispute` | admin | `disputed → in_progress`. | — (new) |
| `POST /requests/:id/images` | client | `{storagePath}` — metadata row; file must already be in the private `request-images` bucket. | part of `createRequest` (photo) |
| `GET /requests/:id/images` | auth | Image rows + backend-signed URLs. | — (new) |
| `POST /requests/:id/offers` | technician | `{price, estimatedDurationMinutes?, message?}`; only on `searching`/`offers_received` and only if eligible; duplicate pending → 409; first offer moves request to `offers_received`. | `submitQuote` |
| `GET /requests/:id/offers` | auth | Offers on a request (status filter, pagination); expiry runs first. | part of `getState` (Compare) |
| `POST /requests/:id/offers/accept` | client | `{offerId}` → `accept_offer()` DB function: chosen `accepted`, all other pending `rejected`, request `offer_accepted`, conversation created — one transaction. | `acceptQuote` |

### 2.5 Offers (technician's own) — `src/routes/offers.routes.ts`
| Method + path | Auth | Purpose | Replaces demo action |
|---|---|---|---|
| `GET /offers/mine` | technician | Own offers. | part of `getState` (MyQuotes) |
| `POST /offers/:id/withdraw` | technician | Withdraw own pending offer. | `withdrawQuote` |
| `POST /offers/expire` | admin | Marks 24 h-expired offers (also runs automatically before offer reads/accept). | — (new; demo had no expiry) |

### 2.6 Wallet + recharge — `src/routes/wallet.routes.ts`
Money **never** moves except through the Postgres functions `charge_commission()` / `approve_recharge()` (migration 005): row locking, idempotency keys `commission:<request_id>` / `recharge:<recharge_id>`, balance floored at 0, remainder as explicit `commission_debt`.

| Method + path | Auth | Purpose | Replaces demo action |
|---|---|---|---|
| `GET /wallet/me` | technician | Own wallet `{balance, commission_debt, version}`. | part of `getState` (local wallet — DELETE) |
| `GET /wallet/me/transactions` | technician | Append-only ledger (pagination). | part of `getState` (local wallet — DELETE) |
| `POST /wallet/me/recharges` | technician | `{amount (≥ min_recharge_dh), paymentMethod: cash\|bank_transfer, referenceNumber?, proofStoragePath?}`. | `createRecharge` |
| `GET /wallet/me/recharges` | technician | Own recharge requests. | part of `getState` |
| `GET /wallet/technicians/:id` | admin | Any technician's wallet. | part of `getState` (AdminWallet) |
| `GET /wallet/recharges` | admin | All recharges (status filter). | part of `getState` (AdminWallet) |
| `POST /wallet/recharges/:id/approve` | admin | → `approve_recharge()`: debt settled first, then balance; idempotent. | `adminReviewRecharge` (approve) |
| `POST /wallet/recharges/:id/reject` | admin | `{reason?}`; credits nothing. | `adminReviewRecharge` (reject) |
| `GET /wallet/recharges/:id/proof` | auth (owner/admin) | Backend-signed URL for the proof file. | — (new; demo had no proof upload) |

### 2.7 Reviews / reports / chat / notifications / AI — `src/routes/community.routes.ts`
| Method + path | Auth | Purpose | Replaces demo action |
|---|---|---|---|
| `GET /reviews/technicians/:technicianId` | auth | Reviews of a technician (+ average). | part of `getState` (Technicians/TechReviews) |
| `GET /reviews/mine` | auth | Own reviews (technician) / given reviews (client). | part of `getState` |
| `POST /reviews/requests/:requestId` | client | `{rating 1–5, comment?}`; one per request (409 on duplicate); owning client of a completed repair only. | `addReview` |
| `POST /reports` | auth | `{reportedTechnicianId, reason, description?, requestId?}`. | `createReport` (demo had no `reportedTechnicianId` — see §5.4) |
| `GET /reports/mine` | auth | Own reports. | part of `getState` |
| `GET /reports` | admin | All reports (status filter). | part of `getState` (AdminRequests) |
| `POST /reports/:id/decide` | admin | `{status: open\|under_review\|resolved\|dismissed, adminDecision?}`; logged + reporter notified. | `resolveReport` |
| `GET /chat` | auth | Own conversations. | — (NEW UI; frontend has no chat screen) |
| `POST /chat/requests/:requestId` | auth | Get-or-create conversation (client + accepted technician only; created automatically on offer acceptance). | — (NEW UI) |
| `GET /chat/:id/messages` | auth | History (pagination). | — (NEW UI) |
| `POST /chat/:id/messages` | auth | `{body}` — send. | — (NEW UI) |
| `POST /chat/:id/read` | auth | Read receipts. | — (NEW UI) |
| `GET /notifications` | auth | In-app notifications (pagination, `unreadOnly`). | — (NEW UI; frontend has none) |
| `GET /notifications/unread-count` | auth | `{unread}`. | — (NEW UI) |
| `POST /notifications/:id/read` | auth | Mark one read. | — (NEW UI) |
| `POST /notifications/read-all` | auth | Mark all read. | — (NEW UI) |
| `POST /ai/assist` | auth | **Skeleton only.** Body `{query, context?}` → `{available:false, reason}` until RAG docs arrive. No endpoint invented. | `assistantChat` (partial — see §5.5) |

### 2.8 Admin — `src/routes/admin.routes.ts`
| Method + path | Auth | Purpose | Replaces demo action |
|---|---|---|---|
| `GET /admin/dashboard` | admin | Counts: users by role, requests by status, pending verifications/recharges, open reports, total commission debt. | part of `getState` (AdminHome, client-side computed) |
| `GET /admin/settings` | admin | All `platform_settings`. | — (new; demo had no settings UI) |
| `PATCH /admin/settings` | admin | Validated: min technicians 1–10, radii strictly increasing, commission 0–0.20, min recharge ≥ 30, expiry 1–168 h; old/new logged, 60 s cache invalidated. | — (new) |
| `GET /admin/debtors` | admin | Technicians with debt + per-repair commission breakdown. | part of `getState` (AdminWallet, client-side) |
| `GET /admin/logs` | admin | Append-only `admin_activity_logs`. | — (new) |
| `GET /admin/reports` | admin | Same handler as `GET /reports` (admin). | part of `getState` |

**Endpoint count check:** 1 + 10 + 11 + 18 + 3 + 9 + 6 + 17 = **75 routes** — matches the build inventory.

**Demo action → endpoint mapping count:** 24 demo actions. Mapped to a backend equivalent: 21 (incl. partials). No backend equivalent: `seedDemo` (delete), `forgotPassword`/`resetPassword` (replaced by Supabase Auth, §4.1), `setProfilePhoto` (replaced by Storage upload + `PATCH /auth/me`, §5.3). `getState` is replaced by ~20 read endpoints, not by one endpoint.

---

## 3. Database tables and relationships (Supabase Postgres, migrations 001–007)

Project: `https://lxhwabtfnvazbmsqbqeh.supabase.co` (FREE tier). All 17 tables + `platform_settings` verified live 2026-12-09 (6 settings rows, RLS `true` everywhere, 5 functions). Money is `numeric(10,2)` MAD everywhere; PKs are `uuid`; timestamps `timestamptz`; PostGIS `geography(Point,4326)` for locations.

### 3.1 Tables

| Table (migration) | Key columns / constraints | Relationships |
|---|---|---|
| `profiles` (001) | `id uuid PK → auth.users(id)`, `role user_role` (client/technician/admin — **no Commercial role**), `full_name`, `phone` (unique when not null), `avatar_url`, `account_status` (active/suspended/banned), `email_verified` | 1:1 → `technician_profiles`, 1:1 → `wallets`; 1:N requests (client), offers, reviews, reports, notifications |
| `platform_settings` (001, seeded 006) | `key text PK`, `value jsonb`, `description`, `updated_by`, `updated_at` | Read by backend (60 s cache); admin-only writes |
| `technician_profiles` (002) | `user_id uuid PK → profiles(id)`, `phone`, `address`, `city`, `location geography(Point,4326)`, `availability` (online/offline/busy), `verification_status` (pending/approved/rejected), `verified_at`, `verified_by` | 1:1 profile; 1:N `technician_verifications`; 1:1 `technician_locations` |
| `technician_verifications` (002) | `id`, `technician_id → profiles`, `admin_id`, `decision` (approved/rejected), `reason`, `visit_notes`, `created_at` — **append-only history** | N:1 technician, N:1 admin |
| `technician_locations` (002) | `technician_id uuid PK → profiles`, `location geography`, `accuracy_meters`, `is_online`, `updated_at` — **one current row per technician**, upserted heartbeat | 1:1 technician |
| `repair_requests` (003) | `id`, `client_id → profiles`, `device_type`, `device_model`, `problem_description`, `location geography`, `status request_status` (8 values, §2.4), `final_price numeric`, `final_price_proposed_by`, `completion_proposed_at`, `completion_confirmed_by_client_at`, `completion_confirmed_by_technician_at`, `accepted_offer_id → offers` | N:1 client; 1:N `request_images`, `offers`; ≤1 accepted offer; ≤1 review; 1:1 `conversations` |
| `request_images` (003) | `id`, `request_id → repair_requests`, `storage_path`, `created_at` | N:1 request; file in private `request-images` bucket |
| `offers` (003) | `id`, `request_id → repair_requests`, `technician_id → profiles`, `price numeric`, `estimated_duration_minutes`, `message`, `status offer_status` (pending/accepted/rejected/withdrawn/expired), `expires_at = created_at + 24 h` | N:1 request + technician; unique partial index: one pending offer per technician per request |
| `reviews` (004) | `id`, `request_id → repair_requests` (unique — one per request), `client_id`, `technician_id`, `rating 1–5` (check), `comment` | N:1 request/client/technician |
| `reports` (004) | `id`, `reporter_id → profiles`, `reported_technician_id → profiles`, `request_id` (optional), `reason`, `description`, `status report_status` (open/under_review/resolved/dismissed), `admin_decision`, `decided_by`, `decided_at` | N:1 reporter, technician, request |
| `conversations` (004) | `id`, `request_id → repair_requests` (unique — one per request), `client_id`, `technician_id` | 1:1 request; 1:N `messages` |
| `messages` (004) | `id`, `conversation_id → conversations`, `sender_id → profiles`, `body`, `read_at`, `created_at` | N:1 conversation/sender |
| `notifications` (004) | `id`, `user_id → profiles`, `type`, `title`, `body`, `related_request_id`, `related_offer_id`, `is_read`, `created_at` | N:1 user |
| `wallets` (005) | `technician_id uuid PK → profiles`, `balance numeric ≥ 0`, `commission_debt numeric ≥ 0`, `version` (optimistic locking), `updated_at` | 1:1 technician; 1:N `wallet_transactions` |
| `wallet_transactions` (005) | `id`, `wallet_id → wallets(technician_id)`, `type` (recharge/commission/adjustment), `amount` (signed), `amount_deducted`, `balance_after ≥ 0`, `debt_after ≥ 0`, `reason`, `related_request_id`, `related_recharge_id`, `idempotency_key text UNIQUE`, `metadata jsonb`, `created_by`, `created_at` — **append-only ledger** | N:1 wallet |
| `recharge_requests` (005) | `id`, `technician_id → profiles`, `amount numeric ≥ 30` (hard floor), `payment_method` (cash/bank_transfer), `reference_number`, `proof_storage_path`, `status` (pending/approved/rejected), `reviewed_by/at`, `review_reason` | N:1 technician |
| `admin_activity_logs` (006) | `id`, `admin_id → profiles`, `action`, `target_type`, `target_id`, `details jsonb`, `created_at` — append-only | N:1 admin |

### 3.2 Enums (001)
`user_role` (client/technician/admin), `account_status` (active/suspended/banned), `availability_status` (online/offline/busy), `verification_status` (pending/approved/rejected), `verification_decision` (approved/rejected), `request_status` (pending/searching/offers_received/offer_accepted/in_progress/completed/cancelled/disputed), `offer_status` (pending/accepted/rejected/withdrawn/expired), `report_status` (open/under_review/resolved/dismissed), `wallet_transaction_type` (recharge/commission/adjustment), `recharge_status` (pending/approved/rejected), `recharge_payment_method` (cash/bank_transfer).

### 3.3 Functions (005 + 007) — all called by the backend with the service-role key only
| Function | Purpose |
|---|---|
| `get_platform_setting(key, default)` | Reads a setting with fallback. |
| `charge_commission(request_id)` | 5% of final price, once per completed request (idempotency `commission:<request_id>`); deducts what the balance covers, floors balance at 0, remainder → `commission_debt`; one ledger row per repair. |
| `approve_recharge(recharge_id, admin_id)` | Idempotency `recharge:<recharge_id>`; settles debt first, then credits balance; one ledger row. |
| `expire_offers()` | Marks pending offers past `expires_at` as expired; returns count. |
| `accept_offer(request_id, offer_id, client_id)` | One transaction: chosen offer accepted, other pending offers rejected, request → `offer_accepted`. |
| `search_nearby_technicians(lat, lng, radius_m, min_balance)` (007) | PostGIS `ST_DWithin`/`ST_Distance`, eligibility in SQL, returns `distance_km` + review stats. Verified live (0 rows on empty DB, expected). Fixed 2026-12-09: `search_path = public, extensions` (PostGIS lives in the `extensions` schema). |
| `validate_request_status_transition()` (003, trigger) | DB-level guard on the status machine. `set_updated_at()` (001), `current_user_role()` / `is_admin()` (006, `SECURITY DEFINER`). |

### 3.4 RLS summary (006, ~37 table policies + 8 Storage policies)
RLS is ON for all 17 tables. Rule in one line: users see only their own rows plus what their role entitles them to; admins read all; **no INSERT/UPDATE/DELETE policy exists on `wallets`/`wallet_transactions` for client roles — money moves only via the service role and the §3.3 functions**. Notable policies: technicians see `searching`/`offers_received` requests and requests they quoted on; clients see offers on their own requests; reviews readable by any authenticated user, insertable only by the owning client of a completed repair; messages writable only by conversation participants; `platform_settings` readable by any authenticated user, writable by admin only. Storage buckets: `request-images` (private), `recharge-proofs` (private), `avatars` (public read, owner-only write into own folder). **Technicians read request images only via backend-signed URLs** — a Storage policy cannot express "assigned technician" (documented in 006).

### 3.5 Settings seed (006) — admin-configurable, backend reads at request time (60 s cache)
`nearby_min_technicians` = 3, `nearby_radii_km` = [5, 10, 25, 50], `min_wallet_balance_dh` = 30, `min_recharge_dh` = 30, `commission_rate` = 0.05, `offer_expiry_hours` = 24.

### 3.6 Indexes (006, 28)
Every FK; `repair_requests (status, created_at DESC)` and `(client_id, created_at DESC)`; `offers (request_id, status, expires_at)` and `(technician_id, created_at DESC)`; `wallet_transactions (wallet_id, created_at DESC)` + unique `idempotency_key`; `notifications (user_id, is_read, created_at DESC)`; `messages (conversation_id, created_at)`; `recharge_requests (technician_id, status, created_at DESC)`; PostGIS GIST on `technician_locations.location` and `repair_requests.location`.

### 3.7 Demo SQLite schema → Supabase mapping (what changes)
| Demo table (`server/src/schema.ts`) | Supabase table | Notes |
|---|---|---|
| `users` (int id, `password_hash`, `reset_token_hash`, `reset_expires_at`, `verified` 0/1, `suspended` 0/1, `lat`/`lng`, `avatar_blob_key`, `specialties` text) | `profiles` + `auth.users` + `technician_profiles` | Passwords move to Supabase Auth (never stored by the app); `verified` → `technician_profiles.verification_status`; `suspended` → `profiles.account_status`; `lat`/`lng` → `technician_locations.location` (geography); `specialties` has **no Supabase column** — see §5.2 (decision needed); avatar blob → `avatars` bucket + `profiles.avatar_url` |
| `services` (int id, technician, name, device_types, price_from, description, active) | **NONE** | No `services` table and no endpoint in the backend — see §5.2 |
| `requests` (int id, `accepted` status, `accepted_quote_id`, `estimate_low/high`, `image_blob_key`) | `repair_requests` + `request_images` | Status `accepted` → `offer_accepted`; estimates are Fixpert output, not stored on the request; image blob → Storage path |
| `quotes` (int id, `eta_days`, `includes`) | `offers` | `eta_days` → `estimated_duration_minutes` (convert days×1440, or add a days field in the UI); `includes` → fold into `message` or drop (decision, §5.4) |
| `reviews` | `reviews` | `text` → `comment` |
| `reports` (subject/detail, status open/resolved) | `reports` | `subject` → `reason`; add `reported_technician_id` (required by backend); status gains `under_review`/`dismissed` |
| `wallets` / `wallet_transactions` / `recharge_requests` (local, int ids, `real` money) | `wallets` / `wallet_transactions` / `recharge_requests` (uuid, `numeric(10,2)`) | Same contract, real backend — **delete the local tables, do not migrate their rows** (§6) |

---

## 4. Frontend components requiring integration

### 4.0 The new client layer (replaces `client/src/api.ts` + `server/src/actions.ts`)

| New piece | File (in `frontend/`) | What it does |
|---|---|---|
| Supabase client | `src/lib/supabase.ts` (new) | `createClient(VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY)` from `@supabase/supabase-js`. Used for: Auth (sign-up/in/out, session, password recovery, Storage uploads), Realtime subscriptions. **Never** the service-role key. |
| REST client | `src/lib/api.ts` (replaces `client/src/api.ts`) | `fetch(VITE_API_URL + path)` with `Authorization: Bearer <access_token>` from the Supabase session; JSON in/out; error shape `{error:{code,message}}` → thrown `ApiError`; 401 → refresh session once via `supabase.auth.refreshSession`, then retry once, then force logout to login. **No `createActionClient`, no `ApiResponse<typeof api, ...>` types.** |
| Auth context | `src/lib/auth.tsx` (new) | `supabase.auth.onAuthStateChange` + `getSession`; exposes `{user, profile, accessToken, role, loading, signOut}`; on sign-in calls `GET /auth/me` (creates/syncs profile); token refresh handled by supabase-js. Replaces `fixme-token`/`fixme-user-id` localStorage keys (delete both on first migrated login). |
| Query client | `src/main.tsx` (change) | Own `QueryClient` from `@tanstack/react-query` (replace `spaceQueryClient` from the SDK). Query keys per resource (`["requests","mine"]`, `["offers", requestId]`, `["wallet","me"]`, …), not one `["state"]` key. Mutations invalidate only their own keys. |
| Types | `src/lib/types.ts` (new) | Supabase-era types: UUID string ids, `role: "client" | "technician" | "admin"`, 8 request statuses, offer/request/wallet/notification/chat shapes matching backend responses. The demo `State` type (`ApiResponse<typeof api, "getState">`) is deleted. |
| Skeletons | `src/components/skeletons.tsx` (new) | Technician/offer/request cards, dashboard stats, profile, wallet, notification list, table row, chat message — shimmer, matching real layout dimensions, no layout shift. (None exist today; see §1.2.) |
| Realtime | in `src/lib/realtime.ts` (new) | Supabase Realtime channels: `postgres_changes` on `offers` (request's offers), `messages` (conversation), `notifications` (own user), `repair_requests` (own/involved). Subscribe per screen, unsubscribe on unmount. Backend stores via REST; Supabase broadcasts the table changes (no backend publisher needed). |

**Routing:** keep the existing in-memory `Route` system and `ROUTE_NAMES` for Phase 1 (lowest risk — no URL structure exists today and the fly-through/history code depends on it). React Router is **not** required for the migration; adding it is a separate decision for later (see §8). Protected routing = the existing `AppInner` role switch (`me.role === "customer" | "technician" | "admin"`), now fed by the Auth context; unauthenticated users may only reach `landing/login/signup/forgot`; add a `verify-email` / `reset-password` route for the Supabase email flows (§4.1).

**ID and field renames the UI must absorb (do them in the API layer, not by editing every screen):** `user.id: number → string (uuid)`; `role "customer" → "client"` (map at the API boundary so `NAV`, `me.role` checks and i18n keys `roles.customer` keep working — or rename the i18n keys; either way, one place); `request.status "accepted" → "offer_accepted"`; `quote.etaDays → offer.estimatedDurationMinutes`; `quote.includes → offer.message` (or drop, §5.4); `review.text → comment`; `report.subject → reason`; money `integer` cents/whole DH → `numeric(10,2)` DH (display with 2 decimals); `user.lat/lng → technician_locations`; `user.specialties →` see §5.2; `user.avatarBlobKey → profiles.avatar_url` (public Storage URL).

### 4.1 Auth screens — `Login`, `Signup`, `Forgot` (`App.tsx:827-1000` approx.)
| Screen | Today (demo action) | Migrated behaviour |
|---|---|---|
| `Login` | `api.login({email, password})` → `{userId, token}`; stores `fixme-token`/`fixme-user-id`; wrong password / suspended errors as toasts. | `supabase.auth.signInWithPassword({email, password})` (or `POST /auth/login`, which is the same call server-side — **recommend direct supabase-js**: one less hop, and refresh is handled by the client). Then `GET /auth/me` for the profile/role; suspended/banned → backend `requireAuth` returns 403 `ACCOUNT_NOT_ACTIVE` — surface as the existing "account suspended" message. Unverified email: Supabase blocks sign-in until confirmed (per project Auth settings) — show the "check your inbox, resend verification" state (new; `supabase.auth.resend`). |
| `Signup` | `api.signup({name, email, password, role: customer\|technician, location})` → immediate login. | `POST /auth/signup {email, password, fullName, role: client\|technician, phone?}`. **Do not auto-login**: with email confirmation on, the session is null — show "verify your email" screen; on return, `POST /auth/complete-profile` (idempotent) if the profile row is missing. Technician signup must then collect phone + location (`PUT /technicians/me`) before they can receive requests — the existing "admin verifies technician accounts" success message stays, but the flow gains the location step. **Admin signup stays impossible in the UI** (and see §5.1: the backend must also reject `role:"admin"` on public signup). |
| `Forgot` + reset | `api.forgotPassword({email})` returns the reset code **on screen**; `api.resetPassword({email, resetToken, newPassword})`. **Delete entirely.** | Supabase Auth email flow, no backend endpoint: `Forgot` calls `supabase.auth.resetPasswordForEmail(email, {redirectTo: <app>/reset-password})`; Supabase sends the link; the `reset-password` route (new) reads the session from the URL hash and calls `supabase.auth.updateUser({password})`. No code is ever displayed; no code is ever accepted from the UI. The "no email is sent" copy is deleted. |
| Session | `fixme-token` / `fixme-user-id` in localStorage; `getState` sends both. | Supabase session (access + refresh tokens, persisted by supabase-js in localStorage under its own keys); `onAuthStateChange` refreshes silently; `POST /auth/refresh` exists as a fallback. Delete the two `fixme-*` keys on migration. |

### 4.2 Landing — `Landing` (`App.tsx`, `LandingHeading`/`LandingCta`/`LandingTextLink`)
- **Unchanged visually.** Data change only: the 3 featured technicians and the counts currently come from `getState` anonymous scope. Backend has **no public/anonymous endpoint** for them (`GET /technicians` and `/nearby` both require auth — see §5.6). Until the public endpoint exists, the landing must either (a) keep a static featured-technician block (no live data), or (b) call the new public endpoint once it is added. Recommend (b) in Phase 2; (a) as the interim. Same for the "Find a Technician" CTA — it routes to `technicians`, which needs auth; keep the existing login gate for now.
- `FloatingFixpert` on landing keeps its existing gating (visitor → login toast). `PhoneFlythrough`, theme toggle, language picker: **no changes** — they touch no API.

### 4.3 Customer screens
| Screen | Today | Migrated behaviour |
|---|---|---|
| `CustomerHome` | Reads `data.requests/quotes/users` from `getState`. | `GET /requests/mine` + `GET /requests/:id/offers` per request with offers (or one `GET /requests/mine` then offers for the top 3). Keep the same cards; add per-card skeletons. |
| `NewRequest` | `api.createRequest({category, brand, model, title, description, location, imageBase64?})`. | Two steps: (1) upload photo (if any) to Supabase Storage `request-images` via the Supabase client (private bucket, path `<userId>/<uuid>.<ext>`), (2) `POST /requests {deviceType: category, deviceModel: brand + " " + model, problemDescription: description, latitude?, longitude?}` (geolocation: browser `navigator.geolocation` → lat/lng, as today), (3) `POST /requests/:id/images {storagePath}` for each photo, (4) `POST /requests/:id/publish` — **new step**: the backend creates requests as `pending` and only `publish` moves them to `searching` where technicians can see them. The UI must publish immediately after creation (one tap: "Submit" = create + publish), or the request will sit invisible. Add the `searching` status to the UI status map (it does not exist in the demo). |
| `Technicians` | `data.users` filter + client-side distance + `MapViewer` pins. | `GET /technicians/nearby?latitude&longitude` (uses the request's or the browser's position; returns `radiusKm`, `technicians[]` with `distance_km`, rating avg/count) for the map list; `GET /technicians/:id` for detail; `GET /reviews/technicians/:id` for the review list. **Replace `MapViewer` (`@hatch/space-sdk/map`) with Leaflet + OpenStreetMap** (original brief) — pins from `nearby` results, same numbered-marker styling. Keep the verified-only filter and search (client-side over the returned page, or `GET /technicians?city=&availability=`). |
| `Compare` | `data.quotes` for the selected request + Fixpert estimate. | `GET /requests/:id/offers` (expiry already applied server-side) + `GET /requests/:id` for the request; Fixpert estimate comes from the `Assistant` result, not the backend. Accept: `POST /requests/:id/offers/accept {offerId}` → request becomes `offer_accepted`, other offers rejected, conversation created. |
| `MyRequests` / `RequestDetail` | `data.requests/quotes/reviews`, 5-step timeline, cancel, review, report. | `GET /requests/mine`, `GET /requests/:id`, `GET /requests/:id/offers`, `GET /requests/:id/images` (signed URLs), `POST /requests/:id/cancel`, `POST /reviews/requests/:id {rating, comment}`, `POST /reports {reportedTechnicianId, reason, description?, requestId?}`. Timeline gains the new states: `searching`, `offer_accepted`, `disputed` (map demo `accepted` → `offer_accepted`; add a "Disputed" branch + `POST /requests/:id/dispute`). Review gating stays (owner + completed + accepted technician + no existing review — the backend enforces it too, 409 on duplicate). |
| `ProfileForm` (customer) | `api.updateProfile` + `api.setProfilePhoto` (base64 blob). | `PATCH /auth/me {fullName?, phone?, avatarUrl?}`; photo: upload to Supabase Storage `avatars` bucket (public, path `<userId>/avatar.<ext>`), then `PATCH /auth/me {avatarUrl: <public URL>}`. Delete photo → `PATCH /auth/me {avatarUrl: null}`. |

### 4.4 Technician screens
| Screen | Today | Migrated behaviour |
|---|---|---|
| `TechHome` | `data.requests/quotes` filtered to the technician. | `GET /offers/mine` + `GET /technicians/me/eligibility` (drives the wallet/verification banners) + `GET /wallet/me`. |
| `Incoming` | `data.requests` with status pending/offers_received + ones quoted on. | `GET /requests/searchable` (403 + reasons if ineligible — surface the reasons: not verified / offline / wallet < 30 / debt > 0). |
| `QuoteForm` / `MyQuotes` | `api.submitQuote({requestId, technicianId, price, etaDays, includes, message})`, `api.withdrawQuote`. | `POST /requests/:id/offers {price, estimatedDurationMinutes: etaDays×1440, message}` (fold `includes` into `message` — see §5.4); `GET /offers/mine`; `POST /offers/:id/withdraw`. Duplicate pending → 409 → show the existing "you already have a pending quote" message. |
| `Repairs` | `data.requests` accepted/in_progress for the technician; `api.updateRepair({requestId, status, finalPrice?})`. | **No single "my repairs" endpoint exists** — derive from `GET /offers/mine` (accepted offers → `GET /requests/:id` each) in Phase 1, and add a backend `GET /requests/assigned` (or equivalent) in Phase 2 if the N+1 is painful (see §5.6). Status changes map to: `POST /requests/:id/start` (→ in_progress), `POST /requests/:id/propose-completion {finalPrice}` (technician confirms), wait for client `confirm-completion`, `POST /requests/:id/dispute` if needed. **Delete the demo one-call `updateRepair` semantics** — final price is now a two-party confirmation, not a technician-only field. |
| `Services` | `api.saveService` / `api.deleteService` on demo `services`. | **No backend endpoint — see §5.2 (decision required before this screen can be migrated).** |
| `TechReviews` | `data.reviews` for the technician. | `GET /reviews/technicians/:technicianId` (own id) + `GET /reviews/mine`. |
| `TechWallet` / `WalletSummary` | Local SQLite wallet (DELETE). | `GET /wallet/me`, `GET /wallet/me/transactions`, `GET /wallet/me/recharges`, `POST /wallet/me/recharges {amount, paymentMethod, referenceNumber?, proofStoragePath?}` (proof: upload to `recharge-proofs` bucket first, then submit path; view via `GET /wallet/recharges/:id/proof` signed URL). Show balance, `commission_debt`, ledger, eligibility banner (wallet < 30 or debt > 0 → "you cannot receive new requests"). |
| `ProfileForm` (technician) | `api.updateProfile` (bio/specialties/location) + photo. | `PATCH /auth/me` (name/phone/avatar) + `PUT /technicians/me {phone, address?, city?, latitude?, longitude?}` + `PUT /technicians/me/location` (heartbeat) + `PUT /technicians/me/availability`. Bio/specialties: see §5.2. |

### 4.5 Admin screens
| Screen | Today | Migrated behaviour |
|---|---|---|
| `AdminHome` | Client-side counts from `getState`. | `GET /admin/dashboard` (server counts). |
| `AdminUsers` | `data.users` + `api.adminSetSuspended`. | `GET /auth/users` (search/role/status filters, pagination) + `PATCH /auth/users/:id/status`. |
| `AdminVerification` | `data.users` unverified-first + `api.adminSetVerified`. | `GET /technicians/verification/pending` + `GET /technicians/:id/verifications` + `POST /technicians/:id/verify {decision, reason?, visitNotes?}`. |
| `AdminRequests` | `data.requests` + `data.reports` + `api.resolveReport`. | **No admin request-list endpoint — see §5.6.** Interim: `GET /admin/dashboard` counts + per-request `GET /requests/:id` is not a list; the list needs a new endpoint. Reports: `GET /reports` + `POST /reports/:id/decide {status, adminDecision?}`. |
| `AdminStats` | Client-side averages from `getState`. | `GET /admin/dashboard` + `GET /admin/debtors` + `GET /admin/logs` (new: audit trail screen, or fold into Stats). |
| `AdminWallet` | Local wallet (DELETE). | `GET /wallet/recharges` + `POST /wallet/recharges/:id/approve` / `POST /wallet/recharges/:id/reject {reason?}` + `GET /wallet/technicians/:id` + `GET /admin/debtors` + `GET /wallet/recharges/:id/proof`. |
| Admin settings | **Does not exist in the UI.** | New screen (or a section in `AdminStats`): `GET /admin/settings` + `PATCH /admin/settings` (validated ranges). |
| `Assistant` (admin) | `api.assistantChat` (added 2026-12-09). | `POST /ai/assist` — skeleton; see §5.5. Keep the admin entry point. |

### 4.6 Fixpert — `Assistant` screen + `FloatingFixpert` (`fixpert.tsx`)
- `FloatingFixpert` (falcon, scroll travel, reserved lane): **no API dependency — no changes.** Keep `fixpert.tsx` and `theme.css` falcon styles byte-for-byte.
- `Assistant` screen: today `api.assistantChat({messages, language})` → `{reply, possibleCauses, followUpQuestions, estimateLow, estimateHigh, needsMoreInfo, requestDraft, deviceGuess}`. Migrated: `POST /ai/assist {query, context?}` returns `{available:false, reason}` until RAG exists. So the migrated `Assistant` must **keep the built-in fallback behaviour client-side** (the per-language fallback replies already in `actions.ts:assistantChat` catch-block — copy them into the frontend as a local fallback module, with credit that they are local, not RAG) and call `/ai/assist` first; when `available:false`, show the local fallback. `requestDraft` / `deviceGuess` / estimates are **not** returned by the backend skeleton — the frontend must generate the draft from the conversation locally (or drop the draft button until RAG lands — decision in §8). **Currency: demo estimates were USD; the Supabase-era contract is DH** (`estimatedPriceRangeDh` in `ai.service.ts`) — the UI must display DH.
- Realtime: none needed for Fixpert (request/response).

### 4.7 Space-SDK dependencies to remove (the standalone `frontend/` cannot use them)
| Import today | Replacement in `frontend/` |
|---|---|
| `createActionClient` / `ApiResponse` (`client/src/api.ts`, `@hatch/space-sdk/client`) | `src/lib/api.ts` (REST, §4.0) + `src/lib/types.ts` |
| `MapViewer` (`@hatch/space-sdk/map`, `App.tsx:10`) | Leaflet + OpenStreetMap (`leaflet`, `react-leaflet` or plain Leaflet), same numbered pins |
| `fileToBase64` (`@hatch/space-sdk/client`, `App.tsx:11`) | Plain `FileReader` / Supabase Storage `upload()` (no base64 round-trip — files go straight to Storage) |
| `spaceQueryClient` (`client/src/main.tsx`) | Own `QueryClient` |
| `ctx.inference.complete` (server-side, `actions.ts:assistantChat`) | `POST /ai/assist` + local fallback (§4.6); no LLM call from the frontend |
| Blob storage for photos (`setProfilePhoto` server action) | Supabase Storage `avatars` / `request-images` / `recharge-proofs` (§3.4) |

**New `frontend/` scaffold (in the GitHub repo, alongside `backend/`):** Vite + React 19 + TypeScript (strict, matching the existing tsconfigs) + Tailwind 4 + TanStack Query + `@supabase/supabase-js` + Leaflet + Lucide. Copy `client/src/{App.tsx, fixpert.tsx, flythrough.tsx, i18n.tsx, theme.css, assets/}` as the starting point; `main.tsx` is rewritten for the new QueryClient + Supabase provider; `api.ts` is replaced (§4.0); `server/` and `drizzle/` are **not** copied. `frontend/.env.example` already exists (see §5.7). The live artifact stays the design reference until the migrated frontend is verified; the artifact itself is **not** edited during the migration — the migration happens in the repo, and the artifact is replaced/swapped only at cutover (decision, §8).

---

## 5. Missing endpoints or configuration

Checked against the route files (not assumed). Each item states whether it needs a **new backend endpoint**, a **frontend-only change**, or a **decision**.

### 5.1 Security gap — public signup accepts `role: "admin"` (FIX BEFORE LAUNCH, backend change)
`validators/auth.validators.ts: roleSchema = z.enum(['client','technician','admin'])` and `auth.service.ts: signup()` inserts whatever role is passed. Anyone can call `POST /auth/signup` with `role:"admin"` and become an admin. **Fix:** in `signup()`, force the role to `client` or `technician` (reject `admin` with 400), and keep admin creation manual only (`profiles.role='admin'` in the Supabase dashboard). The frontend signup must also only offer Customer/Technician (as today). This is a one-line-class backend hardening fix, not a new feature — it must land in Phase 0.

### 5.2 Technician services — NO table, NO endpoint (DECISION REQUIRED, backend change if kept)
The demo `services` table and the `Services` screen (`saveService`/`deleteService`) have **no Supabase equivalent**: no `services` table in migrations 001–007, no service routes. Options (souda to choose, §8):
- **A. Add them (recommended if services stay in the product):** new migration `008_services.sql` (`services`: `id uuid PK`, `technician_id → profiles`, `name`, `device_types text`, `price_from numeric(10,2)`, `description`, `active boolean`, timestamps; RLS owner-manage + public read for approved technicians) + backend `GET/POST /technicians/me/services`, `PATCH/DELETE /technicians/me/services/:id` (or `GET /services/technicians/:id` public) + frontend wiring. Small, well-scoped.
- **B. Drop the Services screen:** technicians describe services in their profile bio/city instead. Loses a working feature; not recommended without souda's explicit OK.
- Related: demo `specialties` (free-text on the user) and `bio` have **no Supabase column**. `technician_profiles` has `phone/address/city/location` only. If bio/specialties stay, add `bio text` + `specialties text` (or `text[]`) to `technician_profiles` in the same migration 008, and extend `technicianProfileSchema` + `PUT /technicians/me`.

### 5.3 Avatar / photo upload — no backend upload endpoint (FRONTEND-TO-STORAGE, no new endpoint needed)
`PATCH /auth/me` accepts `avatarUrl` but nothing uploads a file. Intended path (already supported by migration 006 policies): the frontend uploads directly with the Supabase client to the `avatars` bucket (public read; owner-only write to `<uid>/…`), then `PATCH /auth/me {avatarUrl}` with the public URL. Same for request photos (`request-images`, private; then `POST /requests/:id/images {storagePath}`) and recharge proof (`recharge-proofs`, private; then `POST /wallet/me/recharges {proofStoragePath}`; viewing via `GET /wallet/recharges/:id/proof`). **Verify in Phase 0:** the Supabase JS client can `storage.from('avatars').upload()` with the anon key + user JWT (policies use `auth.uid()`), and that the public URL format is stable. If direct upload is blocked, the fallback is a small backend upload endpoint (service role, signed URL) — decide only if the direct path fails.

### 5.4 Field-level gaps (small, decide in Phase 0)
- **Reports:** backend `POST /reports` requires `reportedTechnicianId` (uuid); the demo report form only asked for subject/detail. The UI must add "which technician" (from the request's accepted offer / a picker). `subject` → `reason` (min 3 chars).
- **Quotes:** demo `includes` (free text, "what's included") has no backend field — fold into `message` (recommended) or drop the field. Demo `etaDays` → `estimatedDurationMinutes` (×1440).
- **Request edit:** backend allows `PATCH /requests/:id` only in `pending`/`searching`; the demo had no edit UI — add an edit affordance or leave create-only (recommend: leave create-only in Phase 1, add edit in Phase 2).
- **Request `location`:** demo stored a free-text location; backend stores `latitude/longitude` (geography) + no text field. The UI keeps the text input for display but must also capture coordinates (browser geolocation, as today in `Technicians`; for `NewRequest`, add an optional "use my location" button). If a text address is needed server-side, add `location_text` to `repair_requests` in migration 008 (decision).

### 5.5 Fixpert / RAG — env-only placeholder (NO ENDPOINT TO INVENT)
- Backend `POST /ai/assist` is a skeleton (`ai.service.ts`): returns `{available:false, reason}` until `RAG_API_URL`/`RAG_API_KEY` are set **and** the request/response contract is provided. The RAG API documentation **does not exist yet** — do not invent endpoints, request shapes, or response shapes.
- Migration plan for Fixpert: Phase 1 wires `Assistant` to `POST /ai/assist` with the local fallback (§4.6). RAG integration is a **separate later task** gated on souda providing the RAG docs. Do not block the migration on RAG.
- Note: the demo `assistantChat` used the space SDK's inference (an LLM) — that capability does not exist in the standalone frontend. The local fallback is intentionally dumber (fixed per-language guidance + request-draft helper). Say so in the UI copy if needed; do not present fallback text as an AI diagnosis.

### 5.6 Missing read endpoints (BACKEND, small additions — approval needed)
| Need | Status today | Fix |
|---|---|---|
| Public/anonymous approved-technician list + counts for the landing page | `GET /technicians` and `GET /technicians/nearby` both `requireAuth`; demo landing was anonymous | Add `GET /technicians/public` (approved only, no location precision beyond city, no wallet data) **or** make `GET /technicians` public-read for approved rows. Recommend the dedicated public route (smallest RLS surface). Needed in Phase 2; Phase 1 landing can use a static featured block. |
| Admin request list | No admin list endpoint (`GET /requests/mine` is client-only, `/searchable` technician-only) | Add `GET /admin/requests` (status/client/technician filters, pagination) reusing `listMyRequests` query logic with an admin role check. Needed for `AdminRequests`. |
| Technician "my repairs" list | No endpoint; must be derived from `GET /offers/mine` + N `GET /requests/:id` | Phase 1: derive client-side. Phase 2: add `GET /requests/assigned` (requests where the caller is the accepted technician) if the N+1 is slow. |
| Offer expiry job trigger | `POST /offers/expire` (admin) exists; auto-runs before reads/accept | No cron needed — the backend already expires lazily. No action. |
| Push/email for important events | In-app notifications exist; **no email is sent by the backend** (only Supabase Auth emails) | Transactional email provider still unchosen — see §8. Not a blocker for the migration; in-app notifications cover the UI. |

### 5.7 Configuration / environment
| Item | Value / change |
|---|---|
| Frontend env (`frontend/.env.example`, already in the repo) | `VITE_SUPABASE_URL=https://lxhwabtfnvazbmsqbqeh.supabase.co`, `VITE_SUPABASE_ANON_KEY=<publishable key>`, `VITE_API_URL=http://localhost:4000/api/v1` (dev) → deployed backend URL (prod). **Never** the service-role key. |
| Backend env (`backend/.env.example`) | `PORT` (Render injects its own — backend reads `env.PORT`, OK), `NODE_ENV=production`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `FRONTEND_URL=<deployed frontend origin>` (comma-separated if several). `EMAIL_*` / `RAG_*` stay empty until those decisions land. |
| CORS | `app.ts`: `cors({ origin: env.FRONTEND_URL.split(',') })` — set `FRONTEND_URL` to the exact deployed origin(s); add Vercel preview origins only if preview deployments are used. No code change needed, only env. |
| Supabase Auth settings (dashboard, verify in Phase 0) | Email provider enabled, **Confirm email ON** (done 2026-12-09, step 6); Site URL = deployed frontend URL; Redirect URLs include `http://localhost:5173/**` (dev) + deployed `/**` (prod) + `/reset-password` path. Email templates: default Supabase templates are acceptable for launch; custom SMTP is optional (see §8). |
| Backend hardening (Phase 0, small) | §5.1 admin-signup fix; add rate limiting on `/auth/*` (none exists today — `app.ts` has helmet + CORS + JSON limit only; recommend `express-rate-limit` on signup/login/refresh, e.g. 10/min/IP, before launch); confirm `NODE_ENV=production` disables stack-trace leakage (already handled by `errorHandler`). |
| Realtime | No backend change. Frontend subscribes with the anon key + JWT (`supabase.channel(...)`); RLS policies already allow participants/owners to read `messages`/`notifications`/`offers`. Verify channel auth in Phase 4 testing. |

### 5.8 Backend deployment / accessibility — localhost is NOT production
The backend currently runs on souda's machine (`npm run dev`, port 4000). The migrated frontend (deployed on Vercel/Netlify) cannot reach `localhost:4000`. Options (prices checked 2026-12-09 from public pricing pages; re-check before committing):

| Host | Free tier (Dec 2026) | Always-on cost | Cold start / limits | Verdict |
|---|---|---|---|---|
| **Render** (recommended) | $0: 512 MB RAM, 750 instance-hours/month/workspace, free static sites | $7/mo "Starter" (0.5 CPU / 512 MB) always-on | Free spins down after 15 min idle; ~30–60 s wake. Free Postgres expires after 30 days — **irrelevant here** (database stays in Supabase). No persistent disk (irrelevant — stateless API), no SSH, single instance. | **Best fit.** GitHub auto-deploy, no card for free, `npm run build && npm start`, env vars in dashboard, free TLS. Use free for staging/testing; **$7/mo Starter for production** so the API never sleeps mid-checkout. |
| Railway | Trial $5 credit / 30 days, then Free plan $1/mo credit (1 vCPU / 0.5 GB, 1 project, 3 services); Hobby $5/mo incl. $5 usage | Hobby $5/mo; a 512 MB always-on Node service costs ~$5/mo in memory alone, i.e. roughly the whole Hobby credit before CPU/egress | No sleep on Hobby; usage-based billing (vCPU ~$20/mo, RAM ~$10/GB/mo, egress $0.05/GB) — costs can surprise | Good DX, but the free tier is effectively $1/mo of credit (not a real free tier) and Hobby is usage-metered. Second choice. |
| Fly.io / Vercel Functions | Fly: free allowance (shared CPU, 256 MB) — tight; Vercel: serverless functions, not a long-running Express server (would need adaptation) | — | — | Not recommended for this Express app without rework. |

**Recommendation: Render.** Staging on the free tier now; production on Starter ($7/mo) when the migration goes live. Deployment steps (Phase 0): create Render web service from `mohamedejjoud-dev/Fixme` (root directory `backend/`, build `npm install && npm run build`, start `npm start`), set the env vars in §5.7, confirm `GET https://<service>.onrender.com/api/v1/health`. Frontend: **Vercel** (free Hobby, GitHub auto-deploy, `frontend/` root, build `npm run build`, env `VITE_*`) — static, global CDN, preview deployments. Netlify is an equivalent alternative; Vercel is recommended only because the frontend is Vite + React. **Decision needed:** souda approves Render (+ $7/mo when live) and Vercel, or picks Railway instead (§8).

---

## 6. What must be REMOVED — and the safe removal order

**Rule: nothing is removed until its Supabase replacement is verified working in the same flow.** The live artifact stays untouched during the migration; removal happens in the `frontend/` repo copy and in the artifact only at cutover (§7, Phase 7).

| # | Remove | Where it lives today | Replacement | Remove when |
|---|---|---|---|---|
| 1 | On-screen password-reset codes | `server/src/actions.ts: forgotPassword` (returns `resetToken` in the response) + `resetPassword`; `users.reset_token_hash` / `reset_expires_at` columns; `Forgot` screen code-entry UI (`App.tsx:969-1000`) | Supabase Auth email link (§4.1) | Phase 1, after the email reset flow is tested end-to-end with a disposable account (Phase 1 checklist). |
| 2 | Seeded demo credentials | `seedDemoData` (`actions.ts:294-383`): `demo1234` for all 12 accounts incl. `admin@fixme.app`; `seedDemo` action | Real Supabase Auth accounts (disposable test accounts in testing; real users in production) | Phase 7 (cutover). **Never** carry them into `frontend/` or the Supabase project. The `seedDemo` action is deleted with `server/` — it must not exist in the migrated repo at all. |
| 3 | Duplicated local wallet | `server/src/schema.ts`: `wallets`, `wallet_transactions`, `recharge_requests` (SQLite) + drizzle `0005_add_technician_wallets.sql` + `actions.ts` `ensureWallet` / `chargeCommissionOnce` / `createRecharge` / `adminReviewRecharge` + `WalletSummary`/`TechWallet`/`AdminWallet` data wiring in `App.tsx` | Backend wallet routes (§2.6) + Supabase `wallets`/`wallet_transactions`/`recharge_requests` (§3.1) | Phase 4, after wallet Phase-4 checklist passes (balance/transactions/commission/debt/recharge all proven against Supabase). The **screens** (`TechWallet`, `AdminWallet`) stay — only their data source changes. |
| 4 | Demo data layer (whole) | `server/src/actions.ts` (all 24 actions), `server/src/schema.ts`, `drizzle/` 0001–0005, `app.db`, `seedDemoData` + all seeded rows (12 users, 13 requests, 12 quotes, 11 services, 4 reviews, 2 reports) | Backend `/api/v1` (75 routes) + Supabase tables (§3) | Phase 7 (cutover), after the Phase 7 full regression passes. The artifact's `server/` is abandoned, not edited in place. |
| 5 | Demo auth/session | `hashPassword`, `sessionToken` (`fixme-session:…`), `localStorage` keys `fixme-token` / `fixme-user-id`, `authUser` helper in `actions.ts` | Supabase Auth session + JWT (§4.0/§4.1) | Phase 1, with the auth screens. |
| 6 | Space-SDK runtime dependencies | `createActionClient`, `MapViewer`, `fileToBase64`, `spaceQueryClient`, `ctx.inference.complete` (§4.7) | REST client, Leaflet, Supabase client, own QueryClient | During the `frontend/` scaffold (Phase 0/1). They cannot ship in the standalone app. |
| 7 | Demo-only UI copy | "No email is sent — use the on-screen code below", any demo/sample wording (already removed from visible UI in 2026-12-09; re-check after migration) | Supabase email copy ("check your inbox") | Phase 1 (auth screens). |

**What is NOT removed:** the UI, `i18n.tsx` dictionaries, `theme.css`, `fixpert.tsx`, `flythrough.tsx`, assets, routes, nav structure, toasts, `Empty` states, role guards. Demo **accounts** are not migrated — test accounts are created fresh in Supabase (disposable), and production starts with zero users except the manually created first admin (§8).

---

## 7. Phased implementation plan

**Working method:** build in `frontend/` in the GitHub repo (branch `frontend-migration`, PR to `main` per phase); keep the live artifact as the design reference; never edit the artifact mid-migration. Each phase ends with its checklist passing before the next starts. Estimated size is given only as relative weight (S/M/L) — no time promises.

### Phase 0 — Decisions, scaffold, hardening (S)
- Get §8 decisions (deployment host, email provider, services/bio, public landing endpoint, admin request list, first admin).
- Scaffold `frontend/` (Vite + React + TS + Tailwind + Query + supabase-js + Leaflet) from `client/src/` (§4.7); wire `frontend/.env.example` values (dev: `VITE_API_URL=http://localhost:4000/api/v1`).
- Deploy backend to Render free tier (staging URL) + set `FRONTEND_URL` (dev `http://localhost:5173` + staging origin); verify health on the deployed URL.
- Backend hardening: §5.1 admin-signup fix; rate limiting on `/auth/*`; verify Supabase Auth settings (Site URL, redirect URLs incl. `/reset-password`).
- Build the skeleton component library (§1.2).
- **Checklist:** `npm run build` + `tsc --noEmit` clean; health 200 on Render staging; `POST /auth/signup {role:"admin"}` → 400; signup/login/refresh rate-limited (11th rapid call → 429 or equivalent); skeletons render in Storybook-style preview (or a scratch route).

### Phase 1 — Auth + shell (M) — the cutover point for identity
- Auth context, REST client, token attach/refresh, protected routes, role guards (§4.0/§4.1); Login/Signup/Forgot/Reset screens on Supabase Auth; delete `fixme-token`/`fixme-user-id`; delete on-screen reset codes.
- Landing shell (static featured block interim), theme/language/fly-through untouched.
- **Checklist:** disposable client + technician sign up → verification email received → confirm → `GET /auth/me` returns profile with correct role; login → dashboard; wrong password → error; unverified email → blocked with resend; forgot → email arrives → link → new password works, old password rejected, link reuse rejected; suspended account → 403 with message; **SQL proof:** `select id, role, email_verified from profiles;` shows the test accounts, no `demo1234` anywhere; roles: client, technician; admin signup attempt (UI + direct API) → rejected.

### Phase 2 — Read paths: landing, technicians, requests, offers, reviews (M)
- Public landing endpoint (§5.6) + featured technicians; `GET /technicians/nearby` + Leaflet map; `GET /technicians/:id`; `GET /requests/mine|searchable`, `GET /requests/:id|/:id/offers|/:id/images`; `GET /reviews/technicians/:id`; `GET /offers/mine`.
- Add the new request statuses (`searching`, `offer_accepted`, `disputed`) to the UI status map + timeline.
- **Checklist:** visitor sees landing + featured techs without logging in; customer sees own requests only; technician sees only `searching`/`offers_received` (+ own quoted); ineligible technician gets 403 + reasons; map pins match `nearby` results and distances; **SQL proof:** `select status, count(*) from repair_requests group by status;` matches the UI.

### Phase 3 — Write paths: requests, offers, status machine, reviews, reports (M)
- Create + publish + images (§4.3); offers create/withdraw/accept; start / propose-completion / confirm-completion / complete / dispute / resolve-dispute; reviews; reports (with `reportedTechnicianId` picker).
- **Checklist (disposable accounts):** full happy path client → request (published, `searching`) → technician offer → client accepts (other offers rejected — **SQL proof:** `select status, count(*) from offers where request_id='<id>' group by status;`) → technician starts → proposes final price → client confirms → `completed` + **exactly one** commission row (**SQL proof:** `select * from wallet_transactions where related_request_id='<id>';` — 1 row, amount = 5% of final price); dispute path charges no commission; review once only (second attempt → 409); report → admin decides → reporter notified.

### Phase 4 — Wallet (M)
- Delete the local wallet (§6.3); wire `TechWallet`/`AdminWallet` to §2.6; recharge + proof upload; admin approve/reject; debtors; eligibility banners.
- **Checklist (disposable technician, all amounts in DH):** wallet created on verification approval; recharge 100 → admin approves once → balance 100, exactly 1 ledger row (second approve → no-op, still 1 row); repair 200 → commission 10, balance 90; repair with balance 6 and commission 10 → deducted 6, balance 0, debt 4; second accepted repair completing while in debt → debt grows by its own commission (e.g. +5 → debt 9); new requests blocked while debt > 0 even with balance ≥ 30; recharge 30 with debt 4 → debt 0, balance 26, still ineligible (< 30); recharge 40 → balance 36, eligible; duplicate recharge approval / duplicate commission → idempotent (row counts unchanged). **SQL proof after each step:** `select balance, commission_debt from wallets where technician_id='<id>'; select type, amount, amount_deducted, balance_after, debt_after, idempotency_key from wallet_transactions where wallet_id='<id>' order by created_at;`

### Phase 5 — Chat + notifications (S/M, new UI)
- Chat screen (list + conversation + send + read receipts) on §2.7 endpoints; Realtime subscriptions (messages, notifications, offers); notification bell + list + unread count + mark read.
- **Checklist:** client and accepted technician exchange messages (Realtime delivery < a few seconds, history persists after reload); non-participants get 403; notifications appear on offer/acceptance/verification/recharge events; unread count decrements on read; unsubscribe on unmount (no duplicate subscriptions).

### Phase 6 — Admin (S/M)
- Dashboard, Users, Verification (+ history), AdminRequests (needs §5.6 endpoint), Stats, AdminWallet, Settings (new screen), Logs.
- **Checklist:** first admin (manual `profiles.role='admin'`, §8) can verify a technician (wallet row created, verification history row appended), suspend/reactivate a user, approve/reject a recharge, decide a report, change a setting (logged with old/new — **SQL proof:** `select * from admin_activity_logs order by created_at desc limit 5;`), see debtors with per-repair breakdown; non-admin calling any `/admin/*` → 403.

### Phase 7 — Fixpert, hardening, cutover (M)
- `Assistant` → `POST /ai/assist` + local fallback (§4.6); DH estimates; admin Fixpert entry kept.
- Full regression: §7 checklist below; fix the 390 px / falcon / truncation items already fixed in the artifact (verify they survive the migration — the falcon lane and label wrapping live in `fixpert.tsx`/`theme.css`/`App.tsx`, which are copied, not rewritten).
- Remove the demo layer (§6.4–6.7); archive the artifact (do not delete until the migrated site has run live for an agreed period — decision §8).
- Push to `main`; deploy frontend (Vercel) + backend (Render Starter $7/mo); switch `VITE_API_URL` / `FRONTEND_URL` to production origins; smoke-test production health + login.
- **Full verification checklist (all must pass):** disposable accounts for all 3 roles; every Phase 1–6 checklist re-run against the **deployed** (not localhost) backend; **SQL proof:** spot-check `profiles`, `repair_requests`, `offers`, `wallet_transactions` after each flow — frontend changes appear in Supabase; wallet/commission math per Phase 4; password recovery by email (Phase 1); mobile 390 px + desktop 1440 px; EN/FR/AR + RTL; light + dark; no console errors; no `demo1234`, no on-screen reset code, no `seedDemo`, no local-wallet code anywhere in `frontend/` (grep); no service-role key in the frontend bundle (grep for `sb_secret` / `service_role`).

---

## 8. Risks and open decisions needing souda's approval before architectural changes

| # | Decision | Options / recommendation | Blocks |
|---|---|---|---|
| D1 | **Backend deployment host** | Render free (staging) → Starter $7/mo (prod) — recommended (§5.8); or Railway Hobby $5/mo. | Phase 0 (deploy) |
| D2 | **Frontend host** | Vercel free (recommended) or Netlify free. | Phase 7 (deploy) |
| D3 | **Transactional email provider** | Still unchosen. Supabase Auth covers verification + password recovery. Backend status/account emails need a provider (e.g. Resend via SMTP/API — `EMAIL_*` placeholders exist). **Not** a migration blocker (in-app notifications cover the UI); decide before launch. | Launch emails only |
| D4 | **Technician services + bio/specialties** | A: add migration 008 + service endpoints (recommended); B: drop the Services screen. Also: add `bio`/`specialties` columns or drop the fields. | Phase 4 (Services screen) |
| D5 | **Public landing endpoint** | Add `GET /technicians/public` (recommended) or make `GET /technicians` public for approved rows. | Phase 2 (landing data) |
| D6 | **Admin request list + technician "my repairs" list** | Add `GET /admin/requests` (+ `GET /requests/assigned` later if needed). Small backend additions. | Phase 6 / Phase 3 |
| D7 | **First admin account** | Manual: sign up a user, then set `profiles.role='admin'` in the Supabase dashboard/SQL (no seed admin in code, by design). Confirm which email souda will use. | Phase 6 testing |
| D8 | **Existing demo data/accounts** | Do **not** migrate them. Production starts empty; test accounts are disposable and deleted after testing. Confirm souda agrees the demo data is abandoned (the artifact keeps it until cutover). | Phase 7 (cutover) |
| D9 | **Chat + notifications UI** | Build minimal versions in Phase 5 (recommended — backend already exists) or defer to after launch. | Phase 5 scope |
| D10 | **Fixpert draft/estimates without RAG** | Keep local fallback + local request-draft helper (recommended) or hide the draft/estimate until RAG lands. | Phase 7 |
| D11 | **Artifact cutover** | Replace the live artifact with the migrated frontend at Phase 7, or run both in parallel for a period. Confirm when the artifact may be retired. | Phase 7 |
| D12 | **Frontend `.env` values** | Souda to provide (securely, never in chat): `VITE_SUPABASE_URL` (known: `https://lxhwabtfnvazbmsqbqeh.supabase.co`), `VITE_SUPABASE_ANON_KEY` (publishable key), deployed `VITE_API_URL` after D1. | Phase 0 |
| D13 | **Request `location_text` + `includes` field** | Add `location_text` to `repair_requests` in migration 008, or keep coordinates only; fold quote `includes` into `message`, or drop it. | Phase 3 |

### Risks (if not decided / not done)
- **R1 — Public admin signup (§5.1):** anyone can self-register as admin today via the API. Fix in Phase 0; do not launch without it.
- **R2 — Two systems in parallel:** until cutover, the artifact (demo) and the migrated frontend (Supabase) are independent systems with different data. Users must not be sent to both. Keep the artifact as the only public face until Phase 7 passes.
- **R3 — `getState` → N+1 reads:** the single bulk fetch becomes ~20 paginated calls. Mitigate with per-resource queries, pagination, and skeletons; watch the request count on dashboards (Phase 2 checklist).
- **R4 — Render free sleep:** the free tier sleeps after 15 min idle (~30–60 s wake). Acceptable for staging; production needs Starter $7/mo (D1).
- **R5 — RAG unknown:** Fixpert will be dumber than the demo (local fallback) until RAG docs arrive. Do not present fallback text as AI diagnosis.
- **R6 — Unverified items in this plan:** the Supabase Storage direct-upload path (§5.3) and Realtime channel auth (§5.7) were verified from migration policies and backend code only, **not** by a live upload/subscription — Phase 0 must prove them with a real upload before building on them. The embedded-join FK names in `technicians.service.ts` / `admin.service.ts` use Postgres' default `<table>_<column>_fkey` names — flagged in SETUP-STATUS.md as the first thing to check if a list endpoint errors in live testing.

---

## Approval requested

Souda — before any implementation starts, please confirm:

1. **D1 + D2:** Render (free staging → $7/mo Starter in production) for the backend and Vercel for the frontend — or your preferred hosts.
2. **D4:** Keep the technician Services screen (add migration 008 + endpoints) or drop it? Same for bio/specialties fields.
3. **D5 + D6:** OK to add the small backend endpoints (`GET /technicians/public`, `GET /admin/requests`, and `GET /requests/assigned` if needed)?
4. **D7:** Which email will be the first admin account (created manually via `profiles.role='admin'`)?
5. **D8:** Confirm the demo data/accounts are abandoned at cutover and production starts empty.
6. **D9 + D10:** Build chat + notifications UI in Phase 5, and keep the local Fixpert fallback until RAG docs arrive?
7. **D11:** May the live artifact be replaced at Phase 7 cutover, or do you want a parallel run first?
8. **D3:** Transactional email provider — choose now, or decide before launch (migration proceeds without it)?
9. **D12:** You will provide the publishable (anon) key securely when Phase 0 starts (URL is already known).

**No architectural changes will be made until you approve this plan (or approve it with changes).**
