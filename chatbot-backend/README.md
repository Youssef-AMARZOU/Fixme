# FixMe : backend de chatbot de réparation

API FastAPI et interface web pour un assistant de demande de réparation au Maroc :
français, anglais, arabe et darija (lettres arabes ou latines), montants en MAD.

Les réponses sont des textes fixes. Un modèle de langage, facultatif, sert uniquement à extraire
des champs du message ; il ne rédige rien de ce que voit le client et ne fournit aucun prix.
Sans aucune clé d'API, tout le parcours fonctionne.

## Démarrer

```bash
cd backend
python -m venv venv
venv/Scripts/pip install -r requirements.txt        # Linux, macOS : venv/bin/pip
cp .env.example .env                                # facultatif
venv/Scripts/uvicorn app:app --port 8000
```

Puis ouvrir http://localhost:8000.

Avec Docker :

```bash
docker build -t fixme .
docker run -p 8000:8000 --env-file backend/.env fixme
```

## Ce que répond le backend

1. Question fréquente (arabe, darija, anglais) : réponse de `backend/data/faq_darija.jsonl`.
2. Prix connu : uniquement les tarifs de `backend/data/repair_prices_verified.jsonl`.
3. Dossier de démonstration (`FX-101`, `FX-102`) : comparatif des devis.
4. Sinon : « pas de tarif vérifié », avec proposition de rédiger une demande.
   Sur une réponse positive (oui, ah, wakha, yes, نعم...), l'annonce est générée sans modèle.

Batterie gonflée, fumée ou surchauffe : une consigne de sécurité précède la réponse.

## API

`POST /api/chat` renvoie une réponse JSON, `POST /chat/stream` la même chose en SSE.

```bash
curl -s http://localhost:8000/api/chat -H "Content-Type: application/json" \
  -d '{"message": "prix écran iPhone 13 Pro"}'
```

| Champ de la réponse | Contenu |
|---|---|
| `reply` | texte à afficher (Markdown) |
| `draft`, `extraction` | à renvoyer tels quels avec le message suivant |
| `dossier_draft` | `title`, `device`, `issue`, `city`, `recommended_photos`, pour pré-remplir un formulaire |
| `provider`, `llm_error` | fournisseur utilisé pour l'extraction, erreur de votre clé |

`GET /health` indique l'état du service.

## Intégrer dans le chatbot d'un autre site

```js
let memo = {};   // draft et extraction de la réponse précédente

async function demander(message) {
  const res = await fetch("https://votre-serveur/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, ...memo })
  });
  if (!res.ok) throw new Error("Erreur " + res.status);
  const data = await res.json();
  memo = { draft: data.draft || "", extraction: data.extraction || {} };
  return data;   // data.reply (Markdown), data.dossier_draft (formulaire)
}
```

Limite : 30 requêtes par minute et par adresse IP. Si les appels passent par le serveur de l'autre site,
tous ses visiteurs partagent cette limite.

## Clés d'API (facultatives)

Priorité :

1. En-têtes de la requête : `X-LLM-Api-Key`, `X-LLM-Base-Url` (https public), `X-LLM-Model`.
2. `COLLAB_API_KEY`, `COLLAB_BASE_URL`, `COLLAB_MODEL`.
3. `FREE_PRIMARY_API_KEY`, puis `FREE_BACKUP_API_KEY`.
4. `GITHUB_TOKEN`, les clés des fournisseurs (`GROQ_API_KEY`...), puis des services sans clé.

Tout fournisseur compatible OpenAI convient. Les variables sont décrites dans `backend/.env.example`.
Prendre un modèle qui répond directement : l'extraction est limitée à 90 tokens.

Ne jamais committer `.env`. Sur un serveur public, limiter `CORS_ORIGINS` à vos domaines.

## Recherche (facultative)

`docker compose up -d` lance Elasticsearch et pgvector en local, sans authentification : à ne pas exposer.
Sans eux, la recherche se fait par mots-clés.

## Licence et données

Le code est sous licence MIT (voir `LICENSE`). La licence ne couvre pas les fichiers de `backend/data/` :

- `known_issues.jsonl` vient d'iFixit, dont les contenus sont en licence CC BY-NC-SA (usage non commercial).
- `repair_prices.jsonl` regroupe des prix relevés sur des sites de boutiques ; non vérifiés.
- `repair_prices_verified.jsonl`, `faq_darija.jsonl`, `dialogues_darija.jsonl`, `glossary_darija.jsonl` :
  données de démonstration, à remplacer par les vôtres.

Vérifier les droits avant de redistribuer ces fichiers.
