# FixMe

FixMe connects people who need electronic-device repairs with nearby repair technicians: customers request repairs, compare quotes and track them; technicians manage profiles/services, send quotes and update repair status; admins manage users, verify technicians and monitor requests and statistics.

![FixMe — page d'accueil](docs/screenshots/landing.jpg)

---

## 📚 Documentation

| Document | Contenu |
|---|---|
| **[README-UTILISATEUR.md](README-UTILISATEUR.md)** | Guide utilisateur : toutes les fonctionnalités avec captures d'écran |
| **[README-TECHNIQUE.md](README-TECHNIQUE.md)** | Vue d'ensemble technique : architecture, langages, protocoles, design patterns, sécurité |

---

## ✨ User / UX — Fonctionnalités principales

- **Assistant IA « Fixpert »** (l'aigle) : prix vérifiés, analyse d'images, brouillon de demande, multilingue (FR / EN / AR / darija).
- **Recherche de techniciens** à proximité (carte + liste), filtres, notes et avis.
- **Parcours client** : décrire le problème → comparer les devis → suivre la réparation → prix final.
- **Espace technicien** : profil, services, devis, mise à jour du statut.
- **Espace admin** : gestion des utilisateurs, vérification des techniciens, statistiques.
- **UX** : responsive, RTL (arabe), mode sombre/clair, `prefers-reduced-motion`.

![Fixpert — chatbot](docs/screenshots/chatbot.jpg)

---

## Stack

- Frontend: React / Vite / TypeScript / Tailwind, React Router, Axios, React Context, Lucide React, Leaflet + OpenStreetMap, Recharts
- Backend (in this repo): TypeScript server actions + SQLite via Drizzle, with migrations in `drizzle/`
- Chatbot: Python / FastAPI (RAG + LLM) — voir `chatbot-backend/`
- Intended production backend: Laravel / MySQL / REST / Sanctum — see `workspace` docs / the Laravel API hand-off PDF in the project notes. Do not change the API contract without approval.

## Run locally

```bash
bun setup-local.ts      # installe les dépendances + compile le client
bun run dev:local       # http://localhost:3000
```

(Le backend chatbot se lance séparément, voir [README-TECHNIQUE.md](README-TECHNIQUE.md#9-démarrage-local).)

## Notes

- `client/src/assets/` contains the logo, Fixpert falcon pieces and exploded-phone hero images.
- `node_modules/`, `dist/`, `app.db` and other build/local artefacts are intentionally NOT included in this archive — install/build them locally.
- `chatbot-backend/` contains the Python (FastAPI) chatbot backend used by Fixpert. To run it locally: `cd chatbot-backend/backend && python -m venv .venv && .venv/Scripts/pip install -r requirements.txt && .venv/Scripts/python -m uvicorn app:app --port 8000`. Copy `backend/.env.example` to `backend/.env` and add your LLM API key (Gemini/OpenAI) for image analysis.
- SECURITY: this code still contains seeded demo accounts sharing a known password (`demo1234`, including an admin account) and a forgot-password flow that returns a reset code on screen. Keep the repository PRIVATE and rotate/remove those credentials, gate seeding behind a non-public setup step, and deliver reset codes via a verified channel before any real deployment or public release.
