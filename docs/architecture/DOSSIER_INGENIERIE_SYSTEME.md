# FixMe : dossier d'ingénierie système

Date : [2026-12-13]. Dépôt analysé : github.com/mohamedejjoud-dev/Fixme, branche main, dernier envoi du 2026-12-13 à 14:04 UTC.
Méthode : lecture du code, sans exécution. Ce qui n'a pas été lu ou testé est signalé à la section 9.

## 1. Mission et périmètre

FixMe met en relation des clients ayant un appareil en panne avec des techniciens, au Maroc. Trois rôles : client, technicien, administrateur. Un assistant conversationnel (Fixpert) aide à décrire la panne.

![Contexte](diagrammes/01_contexte.png)

## 2. Cas d'utilisation

![Cas d'utilisation](diagrammes/02_cas_utilisation.png)

## 3. Exigences fonctionnelles observées

| Réf. | Exigence | Application qui tourne (actions + SQLite) | backend/ Express + Supabase |
|---|---|---|---|
| F01 | Inscription, connexion, profils | Oui | Oui (Supabase Auth, e-mail vérifié) |
| F02 | Publier et annuler une demande | Oui | Oui |
| F03 | Devis : envoyer, retirer, accepter | Oui | Oui, avec expiration (24 h) |
| F04 | Suivi de réparation et prix final | Oui, saisi par le technicien seul | Oui, confirmé par les deux parties |
| F05 | Avis | Oui | Oui |
| F06 | Vérification, suspension, signalements | Oui | Oui |
| F07 | Portefeuille, recharge, commission 5 % | Non | Oui |
| F08 | Appariement par catégorie et rayon | Non | Oui (PostGIS) |
| F09 | Messagerie et notifications | Non | Oui |
| F10 | Assistant de description de panne | Oui (deux chemins, voir 4.2) | Squelette seulement |

## 4. Architecture

![Composants](diagrammes/03_composants.png)

### 4.1 Les quatre briques

| Brique | Rôle | Technologie |
|---|---|---|
| client/ et server/ | Application utilisée aujourd'hui | React 19, actions typées Hatch, SQLite, Drizzle |
| backend/ | Backend de production prévu, non appelé par le client | Express 4, Supabase, PostgreSQL, PostGIS |
| chatbot-backend/ | Assistant du widget Fixpert | Python, FastAPI |
| dataset/ | Pannes et prix de réparation | Fichiers de données (CC BY-SA 4.0 selon le README) |

### 4.2 Deux assistants coexistent

- Le widget flottant (fixpert-chat.tsx) appelle chatbot-backend : réponses en textes fixes, tarifs vérifiés, prix en MAD.
- La page Assistant (App.tsx) appelle l'action assistantChat : le modèle rédige librement et l'estimation est demandée en USD.

Les deux peuvent donc donner des réponses différentes à la même question. Recommandation : garder un seul chemin.

### 4.3 Déploiement local

![Déploiement](diagrammes/04_deploiement.png)

Le relais /chatbot/api/chat n'a été trouvé que dans local-dev-server.ts. Pour un hébergement public, il faut prévoir ce relais (ou un reverse proxy) ; cela n'a pas été testé.

## 5. Interfaces

| Interface | De, vers | Contenu |
|---|---|---|
| POST /actions | SPA, serveur | Appel d'action typée (nom et arguments) |
| POST /chatbot/api/chat | Widget, serveur Bun | message, images, session_id, draft, extraction |
| POST /api/chat | Serveur Bun, FastAPI | Même corps ; en-têtes X-LLM facultatifs |
| POST /chat/stream, GET /health | Intégrateurs | Réponse en flux, état du service |
| /api/v1/auth, technicians, requests, offers, wallet, admin, chat, notifications, reviews, reports | Express | API REST, jeton Supabase |
| POST /api/v1/ai/assist | Express | Répond « indisponible » : liaison non écrite |

## 6. Données

### 6.1 Application qui tourne (SQLite)

![Modèle SQLite](diagrammes/05_classes_application.png)

### 6.2 Cible (Supabase)

![Modèle Supabase](diagrammes/06_classes_supabase.png)

Le diagramme montre les tables principales. Les deux modèles ne sont pas compatibles (rôle customer contre client, devis contre offres, identifiants entiers contre UUID) : passer de l'un à l'autre demande une migration et la réécriture des appels du client.

## 7. Comportement

### 7.1 De la demande à l'avis

![Séquence devis](diagrammes/07_sequence_devis.png)

### 7.2 Assistant Fixpert

![Séquence assistant](diagrammes/08_sequence_assistant.png)

### 7.3 États d'une demande

![États SQLite](diagrammes/09_etats_demande.png)

Ce diagramme montre le parcours prévu. Le code ne l'impose pas entièrement (voir R04 et R05).

![États Supabase](diagrammes/10_etats_supabase.png)

Côté Supabase, les transitions sont imposées par un déclencheur dans la base.

## 8. Sécurité, risques et actions

| Réf. | Gravité | Constat (lu dans server/src/actions.ts sauf mention) | Action |
|---|---|---|---|
| R01 | Critique | forgotPassword renvoie le code de réinitialisation à l'appelant : quiconque connaît un e-mail peut prendre le compte | Envoyer le code par e-mail uniquement |
| R02 | Critique | Comptes de démonstration, dont un administrateur, créés avec un mot de passe connu ; le dépôt est public | Retirer le semis en production, changer les mots de passe, rendre le dépôt privé comme le demande le README |
| R03 | Critique | Mots de passe hachés par une fonction 32 bits non cryptographique ; jeton de session déduit du haché, sans expiration ; aucune limite d'essais trouvée | Argon2 ou bcrypt, sessions aléatoires expirables, limitation de débit |
| R04 | Élevée | updateRepair ne vérifie pas le statut actuel : une demande annulée ou terminée peut être remise en cours | Contrôler la transition |
| R05 | Élevée | acceptQuote ne vérifie pas le statut de la demande, et cancelRequest ne rejette pas les devis en attente : un devis peut réactiver une demande annulée | Vérifier le statut, rejeter les devis à l'annulation |
| R06 | Moyenne | Deux backends et deux modèles de données à maintenir | Choisir la cible et planifier la migration |
| R07 | Moyenne | Le README annonce Laravel et MySQL comme cible, README-TECHNIQUE et le code montrent Express et Supabase | Corriger la documentation |
| R08 | Moyenne | Page Assistant en USD, application destinée au Maroc | Passer en MAD ou retirer la page |
| R09 | Faible | Aucun fichier de licence trouvé pour le code | Ajouter une licence avant tout partage |

Points positifs vus côté backend/ : helmet, contrôle du rôle et du statut du compte, limitation des essais d'authentification (30 par 15 minutes), RLS et fonctions sensibles réservées au rôle de service, commission idempotente.

## 9. Vérification : ce qui est établi et ce qui ne l'est pas

- Aucune partie du dépôt n'a été installée ni exécutée. Les constats R01 à R05 viennent de la lecture du code et restent à reproduire.
- Tests présents : backend/tests (audit-fixes, validators). Non exécutés. Aucun fichier de test vu pour client/ et server/.
- Lecture partielle : App.tsx, une partie des migrations SQL, les contrôleurs Express ; README-UTILISATEUR non lu.
- Le chatbot du dépôt diffère de la version locale fixme-demo (app.py, null_reply.py, llm_client.py) : il accepte notamment un appareil déduit d'une photo, sans qu'il soit cité dans le message.
- Exigences non fonctionnelles (performance, disponibilité, volumétrie) : aucune valeur chiffrée trouvée dans les documents lus.

## 10. Priorités proposées

1. Corriger R01, R02 et R03 avant toute mise en ligne.
2. Corriger R04 et R05, avec des tests de transition.
3. Choisir un backend et un seul assistant.
4. Brancher le client sur le backend choisi, puis mettre la documentation à jour.
