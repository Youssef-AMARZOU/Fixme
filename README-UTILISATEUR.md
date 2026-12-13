# FixMe — Guide Utilisateur

FixMe connecte les personnes ayant un appareil en panne avec des techniciens de réparation à proximité. Voici toutes les fonctionnalités, illustrées.

> Lien de démonstration : https://fixmee.netlify.app/

---

## 1. Page d'accueil

La page d'accueil présente le service en trois rôles (client, technicien, admin) et met en avant l'assistant IA **Fixpert**.

![Page d'accueil](docs/screenshots/landing.jpg)

### Fonctionnalités
- **Langue** : Français / English / العربية (avec bascule RTL pour l'arabe).
- **Thème** : clair / sombre.
- **Se connecter** / **Commencer**.
- Boutons : **« Trouver un technicien »** et **« Essayer le diagnostic IA »**.

![Hero](docs/screenshots/hero-top.jpg)

---

## 2. Assistant IA « Fixpert » (l'aigle)

En haut à droite, un aigle **Fixpert** flotte et se déplace avec le défilement de la page. Cliquez dessus pour ouvrir le chat.

![Fixpert — chatbot](docs/screenshots/chatbot.jpg)

### Ce que le chatbot sait faire
- **Répondre en français, anglais, arabe ou darija**.
- **Donner des prix vérifiés** (en MAD) pour les réparations courantes.
- **Analyser une photo** de votre appareil (joindre par bouton photo ou **Ctrl+V**) et identifier l'appareil + le défaut.
- **Générer un brouillon de demande** de réparation prêt à publier.
- **Réinitialiser le chat**, **modifier** ou **supprimer** un message (clic droit).
- L'aigle **se fige** pendant que le chat est ouvert, et **descend avec le chat** quand vous faites défiler la page.

---

## 3. Trouver un technicien

La section « Rencontrez les techniciens » affiche les techniciens vérifiés avec leur note, leur spécialité et leur localisation.

![Techniciens](docs/screenshots/techniciens.jpg)

### Fonctionnalités
- **Carte** avec les techniciens à proximité (pastilles numérotées).
- **Filtres** : spécialités, note, ville.
- **Profil** de chaque technicien : services, avis, tarifs à partir de.

---

## 4. Parcours client

1. **Créer un compte** (client) — ou se connecter.
2. **Décrire le problème** (ou demander à Fixpert).
3. **Recevoir des devis** de plusieurs techniciens.
4. **Comparer les devis** côte à côte (prix, délai, inclusions, notes).
5. **Accepter un devis** et suivre l'avancement de la réparation jusqu'au prix final.
6. **Laisser un avis** après la réparation.

---

## 5. Espace technicien

- **Profil** : nom, spécialités, zone d'intervention, photos.
- **Services** : créer/modifier/supprimer ses offres (prix, délai, description).
- **Devis** : répondre aux demandes, proposer un prix et un délai.
- **Réparations** : mettre à jour le statut (en cours / terminé) et enregistrer le prix final.
- **Avis** : consulter sa réputation.

---

## 6. Espace admin

- **Gérer les utilisateurs** (suspendre, réactiver).
- **Vérifier les techniciens** (statut « vérifié »).
- **Suivre les demandes** et les statistiques (graphiques).
- **Traiter les signalements**.

---

## 7. Modes & accessibilité

- **Responsive** : mobile, tablette, ordinateur.
- **RTL** pour l'arabe.
- **Mode sombre / clair**.
- **Reduced motion** : animations désactivées si demandé par l'OS.

---

## Sécurité pour l'utilisateur

- Vos données personnelles (numéro IMEI, téléphone) sont **masquées** dans le chatbot.
- Les prix affichés par Fixpert sont **indicatifs** — un technicien confirme après inspection.
