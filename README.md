# FixMe

FixMe connects people who need electronic-device repairs with nearby repair technicians: customers request repairs, compare quotes and track them; technicians manage profiles/services, send quotes and update repair status; admins manage users, verify technicians and monitor requests and statistics.

## Stack

- Frontend: React / Vite / TypeScript / Tailwind, React Router, Axios, React Context, Lucide React, Leaflet + OpenStreetMap, Recharts
- Backend (in this repo): TypeScript server actions + SQLite via Drizzle, with migrations in `drizzle/`
- Intended production backend: Laravel / MySQL / REST / Sanctum — see `workspace` docs / the Laravel API hand-off PDF in the project notes. Do not change the API contract without approval.

## Run locally

```bash
bun install
bun run dev
```

(Or use the package manager / runtime the project was built with; see `package.json`.)

## Notes

- `client/src/assets/` contains the logo, Fixpert falcon pieces and exploded-phone hero images.
- `node_modules/`, `dist/`, `app.db` and other build/local artefacts are intentionally NOT included in this archive — install/build them locally.
- `chatbot-backend/` contains the Python (FastAPI) chatbot backend used by Fixpert. To run it locally: `cd chatbot-backend/backend && python -m venv .venv && .venv/Scripts/pip install -r requirements.txt && .venv/Scripts/python -m uvicorn app:app --port 8000`. Copy `backend/.env.example` to `backend/.env` and add your LLM API key (Gemini/OpenAI) for image analysis.
- SECURITY: this code still contains seeded demo accounts sharing a known password (`demo1234`, including an admin account) and a forgot-password flow that returns a reset code on screen. Keep the repository PRIVATE and rotate/remove those credentials, gate seeding behind a non-public setup step, and deliver reset codes via a verified channel before any real deployment or public release.
