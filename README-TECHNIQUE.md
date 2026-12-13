# FixMe — Documentation Technique

> Vue d'ensemble complète : architecture, langages, protocoles, design patterns, bonnes pratiques, sécurité et base de données. Aucune exception.

---

## 1. Vue d'ensemble du projet

FixMe met en relation des clients ayant un appareil en panne avec des techniciens de réparation à proximité (Maroc). Trois rôles : **client**, **technicien**, **admin**.

Le dépôt contient **quatre briques applicatives distinctes** :

| Dossier | Rôle | Runtime |
|---|---|---|
| `client/` + `server/` | Application web (UI React + server actions) — le vrai frontend | Plateforme Hatch (Bun + TypeScript) |
| `backend/` | Backend REST de production (Express + Supabase) | Node.js ≥ 20 |
| `chatbot-backend/` | Chatbot IA « Fixpert » (analyse d'images, prix, FAQ) | Python 3.12 + FastAPI |
| `dataset/` | Dataset « Device Issues & Repair Prices » (CC BY-SA 4.0) | CSV / Parquet / PNG |
| `supabase/migrations/` | Migrations PostgreSQL (backend Express) | SQL |
| `drizzle/` | Migrations SQLite (serveur Hatch) | SQL |
| `local-sdk/`, `local-dev-server.ts`, `setup-local.ts` | Shim SDK Hatch + serveur de dev local | Bun |

---

## 2. Langages & Frameworks

| Langage / Tech | Utilisation |
|---|---|
| **TypeScript 5.6** | Frontend React + server actions + backend Express |
| **Python 3.12** | Chatbot FastAPI (RAG, LLM, extraction) |
| **SQL (SQLite + PostgreSQL)** | Schémas, migrations, requêtes |
| **HTML / CSS (Tailwind v4)** | Interface utilisateur |
| **React 19** | Composants UI |
| **FastAPI 0.115** | API chatbot |
| **Express 4** | API REST de production |
| **Drizzle ORM 0.45** | Accès SQLite côté serveur Hatch |
| **Supabase (PostgreSQL + Auth + Storage)** | Persistance et authentification du backend Express |
| **Bun 1.3** | Runtime / bundler / package manager |

### Bibliothèques frontend
`@tanstack/react-query` (état serveur), `react-router` (routing), `axios` (HTTP), `lucide-react` (icônes), `leaflet`/`MapViewer` (cartes), `recharts` (graphiques admin), `framer-motion` + `gsap` + `three` (animations), `zod` (validation).

### Bibliothèques backend Express
`@supabase/supabase-js`, `cors`, `helmet`, `express-rate-limit`, `dotenv`, `zod`.

### Bibliothèques chatbot
`fastapi`, `uvicorn`, `openai` (clients compatibles OpenAI), `pydantic`, `httpx`, `psycopg` (pgvector optionnel).

---

## 3. Architecture

```
┌──────────────┐   POST /actions (RPC)   ┌──────────────────┐
│  client/     │ ──────────────────────▶ │  server/         │
│  (React SPA) │ ◀────── JSON ─────────── │  (server actions) │
└──────┬───────┘                         └────────┬─────────┘
       │                                           │ drizzle-orm
       │ POST /chatbot/api/chat (proxy local)      │
       ▼                                           ▼
┌──────────────────┐   REST/SSE   ┌──────────────┐   SQLite (app.db)
│ chatbot-backend/ │ ───────────▶ │  FastAPI     │
│  (client)        │              │  + RAG + LLM │
└──────────────────┘              └──────────────┘
```

Le **frontend de production** (`backend/` Express) communique avec **Supabase** (PostgreSQL) via l'API REST et expose les routes `/api/v1/*`.

### 3.1 Diagrammes d'architecture

> Dossier complet (sources Mermaid `.mmd`, SVG, PDF) : [docs/architecture/](docs/architecture/DOSSIER_INGENIERIE_SYSTEME.md)

**Vue d'ensemble animée**

![Architecture](docs/architecture/architecture.gif)

**Contexte**

![Contexte](docs/architecture/diagrammes/01_contexte.png)

**Cas d'utilisation**

![Cas d'utilisation](docs/architecture/diagrammes/02_cas_utilisation.png)

**Composants**

![Composants](docs/architecture/diagrammes/03_composants.png)

**Déploiement**

![Déploiement](docs/architecture/diagrammes/04_deploiement.png)

**Modèle de données — application (SQLite)**

![Classes application](docs/architecture/diagrammes/05_classes_application.png)

**Modèle de données — cible (Supabase)**

![Classes Supabase](docs/architecture/diagrammes/06_classes_supabase.png)

**Séquence — devis**

![Séquence devis](docs/architecture/diagrammes/07_sequence_devis.png)

**Séquence — assistant Fixpert**

![Séquence assistant](docs/architecture/diagrammes/08_sequence_assistant.png)

**États d'une demande**

![États demande](docs/architecture/diagrammes/09_etats_demande.png)

**États — Supabase**

![États Supabase](docs/architecture/diagrammes/10_etats_supabase.png)

---

## 4. Protocoles & Interfaces

| Protocole | Détail |
|---|---|
| **HTTPS** | Transport sécurisé de toutes les APIs |
| **REST / JSON** | `backend/` (Express) : routes `/api/v1/*`, et `chatbot-backend/` (`/api/chat`, `/health`, `/llm/presets`) |
| **SSE (Server-Sent Events)** | `POST /chat/stream` du chatbot (réponses en flux `data: {...}`) |
| **RPC typé** | `client/` ↔ `server/` via `createActionClient` : `POST /actions` avec `{ action, args }` |
| **Auth (JWT / OAuth)** | Supabase Auth (backend Express) ; token de session maison côté serveur Hatch |
| **SQLite WAL** | Journalisation `PRAGMA journal_mode=WAL` côté Hatch |
| **PostgreSQL + PostGIS** | Géolocalisation, recherche de techniciens à proximité (`nearby_search`) |

---

## 5. Design Patterns

| Pattern | Où |
|---|---|
| **Server Actions (RPC)** | `server/src/actions.ts` : chaque opération = une action typée (`defineAction`) |
| **Architecture en couches** | `backend/src/` : `routes/` → `controllers/` → `services/` → (Supabase) |
| **Repository / Data Mapper** | `server/src/schema.ts` (Drizzle) + `chatbot-backend/prices.py`, `rag.py` |
| **Validation de schéma** | `zod` (TS) / `pydantic` (Python) sur toutes les entrées |
| **Middleware chain** | `backend/src/middleware/` : auth, rate-limit, validate, errorHandler |
| **Injection de contexte** | `Ctx` (db, blobs, inference, invalidateQueries) injecté dans chaque action |
| **RAG (Retrieval-Augmented Generation)** | `chatbot-backend/rag.py` + `hybrid.py` : FAQ, glossary, prix vérifiés |
| **Router déterministe + LLM en secours** | `chatbot-backend/app.py` : réponses fixes d'abord, extraction LLM ensuite |
| **Redaction PII / IMEI** | `redact_pii_and_imei` avant tout traitement |
| **Rate limiting** | `express-rate-limit` (Express) + `check_rate_limit` (chatbot : 30 req/min/IP) |
| **Seed idempotent** | `seedDemoData` : ne seed que si la table est vide |
| **Optimistic / scoped reads** | `loadState` filtre les données selon le rôle du viewer |

---

## 6. Sécurité & Bonnes pratiques

- **Zéro hallucination** (chatbot) : réponses fixes + extraction de champs uniquement ; le LLM ne rédige ni prix ni diagnostic garanti.
- **Secrets** : `.env` dans `.gitignore` — aucune clé API n'est versionnée.
- **RLS (Row Level Security)** : activé sur toutes les tables Supabase (`006_rls_indexes_admin_logs_settings.sql`).
- **CORS** : `CORS_ORIGINS` configurable (chatbot) + middleware Express.
- **Rate limiting** : protège les endpoints contre l'abus.
- **PII / IMEI** : masqués avant traitement.
- **Types stricts** : `tsconfig.base.json` (`strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`).
- **Migrations versionnées** : `supabase/migrations/001..013` et `drizzle/0001..0004`.
- **Idempotence** : migrations et seeds ré-exécutables sans doublons.

---

## 7. Base de données

### SQLite (serveur Hatch)
Tables : `users`, `services`, `requests`, `quotes`, `reviews`, `reports` (`drizzle/`).

### PostgreSQL / Supabase (backend Express)
`supabase/migrations/` :
- `001` extensions + enums + `profiles`
- `002` techniciens + localisations + vérifications
- `003` demandes + images + offres
- `004` avis + signalements + chat + notifications
- `005` portefeuilles + transactions + recharges + fonctions
- `006` RLS + index + logs admin + paramètres
- `007` recherche de techniciens à proximité (PostGIS)
- `008` services techniciens + champs profil
- `009` grants service_role
- `010` localisation client + catégories d'appareils + spécialités
- `011` durcissement RLS
- `012` mise en relation marketplace (matching)
- `013` crédit wallet admin

---

## 8. Chatbot Fixpert — pipeline

1. **Guardrails** : PII/IMEI masqués, injection bloquée, périmètre vérifié.
2. **Routeur déterministe** : prix vérifiés (`repair_prices_verified.jsonl`), FAQ, dossiers de démo.
3. **Extraction LLM (vision)** : si une image est jointe, un modèle vision (Gemini/OpenAI/Claude) identifie appareil + panne.
4. **Réponse** : texte fixe en fr / en / ar / darija + brouillon de demande.

Fournisseurs LLM : Gemini, OpenAI, Claude (OpenRouter), Groq, + secours sans clé. Priorité : en-têtes `X-LLM-Api-Key` → `COLLAB_*` → `FREE_*` → `KEYLESS_FALLBACK`.

---

## 9. Démarrage local

```bash
# Frontend (une seule commande)
bun setup-local.ts      # patche package.json + installe + compile
bun run dev:local       # http://localhost:3000

# Backend chatbot (autre terminal)
cd chatbot-backend/backend
python -m venv .venv
.venv/Scripts/pip install -r requirements.txt
Copy-Item .env.example .env   # + clé LLM
.venv/Scripts/python -m uvicorn app:app --port 8000
```

---

## 10. Dataset

`dataset/` : 10 964 problèmes, 4 538 réparations, 2 966 lignes de prix (MAD) — **CC BY-SA 4.0** (voir `dataset/LICENSE`).
