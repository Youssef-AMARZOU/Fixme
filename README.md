# FixMe

<div align="center">
  <img src="docs/assets/fixme-logo.png" alt="FixMe" width="80" />
  <img src="docs/assets/boost-hub-logo.png" alt="Boost Hub" width="80" />

  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/fixme-title-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/fixme-title-light.svg" />
    <img src="docs/assets/fixme-title-light.svg" alt="FixMe" height="72" />
  </picture>
  <p><b>Un appareil en panne ?</b> <i>Réparons-le.</i></p>
  <p>Phones · Tablettes · PC — Prix vérifiés en MAD · Assistant IA « Fixpert »</p>

  <p>
    <a href="https://github.com/mohamedejjoud-dev/Fixme"><img src="https://img.shields.io/badge/GitHub-FixMe-orange" alt="GitHub" /></a>
    <a href="https://www.kaggle.com/datasets/amarzouyoussef/device-issues-phones-tablets-laptops"><img src="https://img.shields.io/badge/Kaggle-Dataset-20beff" alt="Kaggle" /></a>
    <a href="dataset/LICENSE"><img src="https://img.shields.io/badge/License-CC%20BY--SA%204.0-blue" alt="License" /></a>
    <img src="https://img.shields.io/badge/TypeScript-5.6-3178c6" alt="TypeScript" />
    <img src="https://img.shields.io/badge/React-19-61dafb" alt="React" />
    <img src="https://img.shields.io/badge/Python-FastAPI-009688" alt="FastAPI" />
  </p>
</div>

FixMe connects people who need electronic-device repairs with nearby repair technicians: customers request repairs, compare quotes and track them; technicians manage profiles/services, send quotes and update repair status; admins manage users, verify technicians and monitor requests and statistics.

![FixMe — page d'accueil](docs/screenshots/landing.jpg)

---

## 👥 Équipe

| Rôle | Nom |
|---|---|
| **Fondateur** | Mohamed EJJOUD |
| **Co-fondateur** | Youssef AMARZOU |
| **Co-fondateur** | Youssef KHOMSI |

## 📚 Documentation

| Document | Contenu |
|---|---|
| **[README-UTILISATEUR.md](README-UTILISATEUR.md)** | Guide utilisateur : toutes les fonctionnalités avec captures d'écran |
| **[README-TECHNIQUE.md](README-TECHNIQUE.md)** | Vue d'ensemble technique : architecture, langages, protocoles, design patterns, sécurité |
| **[Dossier d'ingénierie système](docs/architecture/DOSSIER_INGENIERIE_SYSTEME.md)** | Diagrammes (contexte, cas d'utilisation, composants, déploiement, classes, séquences, états) + risques |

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

## 🚀 Commercialisation

### Proposition de valeur
- **Pour les clients** : un devis comparé en quelques minutes au lieu de plusieurs appels, des techniciens vérifiés, un prix final transparent (en MAD), le tout en français, arabe et darija.
- **Pour les techniciens** : un flux de demandes qualifiées, une vitrine (profil, services, avis), une file unique de devis.
- **Pour la plateforme** : une place de marché locale de la réparation d'appareils électroniques au Maroc.

### Marché cible
Particuliers (B2C) et petits ateliers de réparation au Maroc — téléphones, tablettes, PC, consoles.

### Modèle économique (à valider)
- **Commission** prélevée sur les réparations payées via la plateforme.
- **Abonnement / mise en avant** pour les techniciens (profil vérifié, badge, position dans les résultats).
- **Frais de mise en relation** par devis accepté.

### Canaux d'acquisition
- Référencement local (SEO) et Google Maps.
- Réseaux sociaux (Instagram, TikTok, Facebook) — démonstrations de réparation.
- Partenariats avec ateliers et revendeurs d'accessoires.

### Avantages concurrentiels
- Assistant IA « Fixpert » (diagnostic + analyse de photo + prix vérifiés).
- Données de prix réelles (`dataset/`, 2 966 lignes de prix MAD, CC BY-SA 4.0).
- Expérience multilingue (FR / EN / AR / darija) et RTL.

> ⚠️ Cette section est une **ébauche** à adapter avec les chiffres et choix réels (prix, commission, cibles).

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
