# FixMe — Phase 5 live test checklist: Authentication, Registration & Admin Account Management

**Scope:** backend auth/account phase completed 2026-12-09 (84 routes, migration 008).
**How to test:** against the LIVE Supabase project (`lxhwabtfnvazbmsqbqeh.supabase.co`) with the
backend running locally (`cd backend && npm run dev`, port 4000) and real keys in `backend/.env`.
**Rules:** disposable test accounts ONLY — never production accounts or financial data. Delete test
accounts from Supabase Auth + `profiles` after the run. Every check needs a SQL proof query;
a UI-only "it looked right" does not pass a check.

**Prerequisites (run first, in order):**
- [ ] Migration 008 run in the Supabase SQL Editor (after 001–007) — verify with the queries at
      the bottom of `008_technician_services_profile_fields.sql`.
- [ ] Backend on `main` pulled, `npm install` (includes `express-rate-limit`), `npm run dev` running.
- [ ] `GET http://localhost:4000/api/v1/health` → 200 `{"status":"ok",...}`.
- [ ] Supabase Auth: Email provider enabled, **Confirm email ON** (done 2026-12-09 step 6).

## 0. First Super Admin (do this FIRST — admin tests need it)

- [ ] Sign up normally (frontend or `POST /auth/signup`) as a **client** with
      `mohamedjoud257@gmail.com`, choose your own password, click the Supabase verification link.
- [ ] Run `npm run init-admin -- mohamedjoud257@gmail.com` (backend dir, real `.env`).
      Expect: `First Super Admin initialized: mohamedjoud257@gmail.com`.
- [ ] Re-run the script. Expect: `An admin already exists... nothing changed.` (idempotent).
- [ ] Run it with a different email. Expect: refusal, exit 2, nothing changed.
- [ ] Log in as that admin. Expect: dashboard loads, role `admin`.
- [ ] SQL proof: `select id, role from profiles where id = (select id from auth.users where email = 'mohamedjoud257@gmail.com');` → role `admin`.

## 1. Customer lifecycle (disposable account, e.g. `test-client-1@example.com`)

- [ ] Sign up `POST /auth/signup {email, password (≥8 chars), fullName, role:"client", phone:"06 12 34 56 78"}`.
      Expect 201, `emailVerificationRequired: true`, session null.
- [ ] SQL proof: `select role, phone, email_verified, account_status from profiles where id = '<id>';`
      → role `client`, phone **`+212612345678`** (normalized), `email_verified` false, `active`.
- [ ] Try to log in BEFORE verifying. Expect: Supabase rejects (email not confirmed).
- [ ] Click the verification link in the inbox, then log in. Expect 200 + session.
- [ ] `GET /auth/me` with the token. Expect profile, `email_verified` true.
- [ ] SQL proof after login: `email_verified` is now true in `profiles`.
- [ ] `PATCH /auth/me {fullName, phone:"07 98 76 54 32"}`. Expect updated profile.
- [ ] SQL proof: phone is now `+212798765432`.
- [ ] Sign up a second client with the SAME phone. Expect 400 `PROFILE_CREATE_FAILED`.
      Then sign up with the same EMAIL again. Expect 400 (Supabase: user already exists) — the
      first attempt must NOT have left an orphan Auth user (check in Supabase Auth → Users).
- [ ] Password recovery: `supabase.auth.resetPasswordForEmail(email)` from the frontend → link
      arrives by email → set a new password → log in with the new password, old password rejected.
      Confirm NO reset code is ever shown on screen anywhere.
- [ ] Log out (`POST /auth/logout`), then call `GET /auth/me` with the old token. Expect 401.
- [ ] Sign up with password `short` (7 chars). Expect 400. Sign up with bad phone `123`.
      Expect 400 with the Moroccan phone message.

## 2. Technician lifecycle (disposable account, e.g. `test-tech-1@example.com`)

- [ ] Sign up as `technician` with phone `+212 612 345 678`. Expect 201, verification required.
- [ ] **NEW — signup persists profile + services (added 2026-12-09):** sign up a technician
      (`test-tech-signup@example.com`) with the full payload:
      `POST /auth/signup {email, password (≥8), fullName, role:"technician", phone:"0612345678",
      technicianProfile:{phone:"0612345678", address:"12 Rue Test", city:"Casablanca",
      latitude:33.5731, longitude:-7.5898, specialties:"Phone, Laptop"},
      services:[{name:"Screen replacement"},{name:"Battery replacement", priceFrom:59}]}`.
      Expect 201 with `technicianProfile: {stored: true, verificationStatus: "pending", servicesStored: 2}`,
      session null, `emailVerificationRequired: true`.
- [ ] **SQL proof — BEFORE first login (the profile must already be on the server, no local draft):**
      `select user_id, phone, city, verification_status, availability from technician_profiles where user_id = '<id>';`
      → phone `+212612345678`, city `Casablanca`, `pending`, `offline`.
      `select technician_id, is_online from technician_locations where technician_id = '<id>';`
      → one row, `is_online` false.
      `select name, price_from from services where technician_id = '<id>' order by name;`
      → `Battery replacement` 59.00, `Screen replacement` 0.00.
- [ ] **Signup validation (all expect 400):** technician without GPS (`technicianProfile` without
      `latitude`/`longitude`); technician without phone (neither top-level `phone` nor
      `technicianProfile.phone`); technician with bad phone `123`; client sending
      `technicianProfile` or `services`; technician sending 11 services.
- [ ] **Duplicate services are impossible:** sign up a technician with
      `services:[{name:"Screen replacement"},{name:" screen replacement "}]` → expect 201,
      `servicesStored: 2`, but SQL shows ONE `services` row for that name. Then, after login,
      `POST /technicians/me/services {name:"Screen Replacement"}` → expect 201 with the EXISTING
      service row (same `id`), and `GET /technicians/me/services` still lists it once.
- [ ] **Failure leaves no half-registered technician:** sign up a technician whose `services`
      contains an invalid entry (e.g. `priceFrom: -5`) → expect 400, and SQL shows NO row in
      `profiles`, `technician_profiles`, `technician_locations` or `services` for that email, and
      Supabase Auth → Users shows NO user for that email (orphan cleanup via FK cascade).
- [ ] Verify email, log in. `GET /technicians/me` → Expect 200 with the profile saved at signup
      (`pending`, city `Casablanca`, specialties `Phone, Laptop`) — NOT 404, and NO draft banner
      should appear (the local draft is no longer needed for new signups).
- [ ] `PUT /technicians/me {phone:"0612345678", address, city:"Casablanca", latitude:33.5731, longitude:-7.5898, bio, specialties:"Phone, Laptop"}`.
      Expect 200, `verification_status` = `pending`.
- [ ] SQL proof: `select phone, verification_status, bio, specialties from technician_profiles where user_id='<id>';`
      → phone `+212612345678`, `pending`, bio/specialties saved. Location row exists in
      `technician_locations`.
- [ ] `PUT /technicians/me` WITHOUT phone. Expect 400. With phone `05 12 34 56 78`. Expect 400.
- [ ] `GET /requests/searchable` as this technician. Expect 403 `NOT_ELIGIBLE_FOR_NEW_REQUESTS`
      (not verified yet) — pending technicians cannot see/offer on requests.
- [ ] Services: `POST /technicians/me/services {name:"Screen replacement", deviceTypes:"Phone", priceFrom:89, description}` → 201.
      `GET /technicians/me/services` → lists it. `PATCH /technicians/me/services/:id {priceFrom:99}` → updated.
      `GET /technicians/:id/services` as another signed-in user → lists active services (approved only — expect 404 while pending).
- [ ] Admin (from §0) approves: `POST /technicians/:id/verify {decision:"approved", reason, visitNotes}`.
      Expect 200, `verification_status` = `approved`.
- [ ] SQL proof: one row in `technician_verifications` (decision approved, admin id set); one row
      in `wallets` (balance 0, debt 0) created on approval.
- [ ] `GET /technicians/:id/services` now works for other users. `GET /technicians/public` WITHOUT
      any token → 200, approved technicians listed, **no `phone` field in any row**.
- [ ] Technician logs in, `GET /technicians/me/eligibility` → check `eligible`/`reasons`/`wallet`.
- [ ] Update profile: `PUT /technicians/me {phone:"07 11 22 33 44", ...}` → phone normalized to `+212711223344`.
- [ ] **Rejection + re-application:** admin rejects a second test technician
      (`POST /technicians/:id/verify {decision:"rejected", reason}`) → status `rejected`;
      that technician's `GET /requests/searchable` → 403. Technician re-submits
      `PUT /technicians/me` → status back to `pending` (SQL proof), admin can approve again;
      `technician_verifications` now has 2 rows for them.

## 3. Admin account management (as the §0 admin)

- [ ] `GET /auth/users` → lists all test users. Filter `?role=technician`, `?accountStatus=active`,
      `?search=06` (phone search) — each returns only matching rows.
- [ ] `GET /auth/users/:id` → full detail: `profile` + `technicianProfile` + `verifications` (last 5)
      + `wallet` + `services`. For a client, `technicianProfile` is absent.
- [ ] `GET /technicians/verification/pending` → pending technicians only.
- [ ] `GET /technicians/:id/verifications` → append-only history for that technician.
- [ ] `GET /admin/requests` → all requests (needs at least one test request — create one as a test
      client first, `POST /requests` + `POST /requests/:id/publish`). Filter `?status=searching`.
- [ ] `GET /requests/assigned` as a test technician with an accepted offer → only their repairs
      (set up: test client request → test technician offer → client accepts).
- [ ] Suspend: `PATCH /auth/users/:id/status {accountStatus:"suspended"}` on a test client.
      That client calls `GET /auth/me` → Expect 403 `ACCOUNT_NOT_ACTIVE`. Reactivate
      (`{accountStatus:"active"}`) → login works again.
- [ ] Admin tries to suspend THEMSELF. Expect 403. Admin tries to change their OWN role. Expect 403.
- [ ] Promote a test client to admin: `PATCH /auth/users/:id/role {role:"admin"}` → 200, logged.
      SQL proof: `select action, details from admin_activity_logs where target_id='<id>' order by created_at desc;`
      shows `user_role_changed`. Demote them back to `client` afterwards.
- [ ] `GET /admin/logs` → shows the status/role/verification actions above.

## 4. Security tests (all must FAIL the attempt, backend-side)

- [ ] Public admin registration: `POST /auth/signup {role:"admin", ...}` → **400** (not 201).
- [ ] `POST /auth/complete-profile {role:"admin"}` with a valid token → role stays `client`
      (check `GET /auth/me` → role `client`).
- [ ] Non-admin calls `GET /admin/dashboard`, `GET /auth/users`, `POST /technicians/:id/verify`,
      `GET /admin/requests` → **403** each.
- [ ] Technician A calls `GET /technicians/me/services` — sees only their own; `PATCH
      /technicians/me/services/:id` of technician B's service → **403**.
- [ ] Client A calls `GET /requests/:id` of client B's request → **403**.
- [ ] Client calls `GET /wallet/me` (technician-only) → **403**.
- [ ] Expired/invalid token on `GET /auth/me` → **401**. Missing token → **401**.
- [ ] Duplicate signup (same email) → 400, no duplicate `profiles` row (SQL proof: count by email in `auth.users`).
- [ ] Duplicate pending offer on the same request by the same technician → **409**.
- [ ] Rate limit: 31 rapid `POST /auth/login` with wrong passwords from one IP → the 31st returns **429**.
- [ ] SQL proof that RLS holds: as a signed-in client, a direct Supabase REST read of another
      user's `profiles` row / `wallets` row returns nothing (use the anon key + user JWT in the
      Supabase dashboard API docs or a small script — never the service-role key).

## 5. UI tests (frontend artifact edit — after the backend checks above pass)

Run after the frontend is wired to these endpoints (separate task). Desktop 1440px + mobile 390px,
EN / FR / AR (RTL), light + dark, loading/error/empty states on every screen touched above:
signup (client + technician, incl. phone + location/GPS step), email-verification waiting screen,
pending-approval screen, rejection message, suspended-account message, profile edit, services
screen, admin Users / Verification / Requests screens, public landing technicians (no phone shown).

## SQL proof queries (quick reference)

```sql
-- profiles after signup
select id, role, phone, email_verified, account_status, created_at from profiles order by created_at desc limit 10;
-- technician + verification + wallet after approval
select user_id, phone, verification_status, verified_at, bio, specialties from technician_profiles where user_id = '<tech-id>';
select technician_id, decision, reason, admin_id, created_at from technician_verifications where technician_id = '<tech-id>' order by created_at;
select technician_id, balance, commission_debt from wallets where technician_id = '<tech-id>';
-- services
select id, technician_id, name, device_types, price_from, active from services where technician_id = '<tech-id>';
-- admin audit trail
select admin_id, action, target_type, target_id, created_at from admin_activity_logs order by created_at desc limit 10;
-- public listing must never expose phones (check the API response, not the DB)
-- migration 008 applied?
select column_name from information_schema.columns where table_schema='public' and table_name in ('technician_profiles','repair_requests') and column_name in ('bio','specialties','location_text');
select tablename, rowsecurity from pg_tables where schemaname='public' and tablename='services';
```
