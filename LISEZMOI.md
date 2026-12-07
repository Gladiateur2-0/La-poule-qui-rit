# La Poule Qui Rit — Application de commandes de palettes d'œufs

Application web complète : les clients commandent leurs palettes, le fournisseur
reçoit les commandes en temps réel, fixe la date de livraison, et le client est notifié.

## Démarrer (Windows)

1. Installez **Node.js** (version 18 ou plus récente) : https://nodejs.org
2. Double-cliquez sur **`demarrer.bat`**.
3. Le navigateur s'ouvre sur http://localhost:3000

Au tout premier lancement, la fenêtre noire affiche l'**identifiant et le mot de passe du
compte fournisseur**. Notez-les (vous pourrez changer le mot de passe dans l'application).
Pour choisir vous-même ce mot de passe, mettez-le dans `config.json` avant le premier lancement.

Sur Mac ou Linux : `node server.js` dans ce dossier.

## Comptes de test (déjà prêts)

| Rôle | Identifiant | Mot de passe |
|---|---|---|
| Fournisseur | `fournisseur` | `Poule2026!` |
| Client | `client.test` | `Client2026!` |

Le client de test a déjà ses informations remplies (Boulangerie Test Akwa).
Ils sont créés au premier lancement à partir de `config.json`.
**Avant d'utiliser l'application pour de vrai**, changez le mot de passe fournisseur
(dans l'application) et retirez le bloc `clientsTest` de `config.json`.

## Ce que fait l'application

**Client**
- Création de compte par identifiant + mot de passe, ou connexion Google (si configurée).
- Saisie : nom, téléphone, adresse, NIU, RCCM, nombre de palettes, date souhaitée.
- Montant calculé en direct : 3 000 FCFA la palette.
- Message automatique à la commande :
  « Votre commande de X palettes à X FCFA a bien été prise en compte, livraison prévue pour le [date] ».
- Notification (cloche, bannière, notification Windows) quand le fournisseur accepte,
  avec la date de livraison confirmée. Historique et suivi de chaque commande.

**Fournisseur**
- Commandes reçues en temps réel, avec alerte sonore et notification.
- Indicateurs : commandes en attente, palettes à confirmer, palettes du jour, chiffre accepté.
- Accepter (avec date de livraison), refuser, marquer comme livrée.
- Recherche, filtres, export CSV (ouvrable dans Excel).

## Réglages (`config.json`)

| Clé | Rôle |
|---|---|
| `port` | Port du serveur (3000 par défaut) |
| `prixPalette` | Prix d'une palette en FCFA (3000) |
| `googleClientId` | Identifiant OAuth Google pour activer « Continuer avec Google » |
| `fournisseur.identifiant` / `motDePasse` | Compte fournisseur créé au premier lancement |

### Activer la connexion Google (Gmail)
1. https://console.cloud.google.com → APIs et services → Identifiants → Créer un
   « ID client OAuth » de type **Application Web**.
2. Dans « Origines JavaScript autorisées », ajoutez l'adresse de l'application
   (ex. `http://localhost:3000`, puis votre nom de domaine une fois en ligne).
3. Copiez l'ID client dans `googleClientId` de `config.json`, puis relancez.

## Mettre l'application à disposition de vos clients

Sur votre ordinateur, seuls les appareils de votre réseau peuvent l'ouvrir
(http://ADRESSE-IP-DU-PC:3000). Pour que vos clients commandent depuis n'importe où,
hébergez ce dossier chez un hébergeur Node.js (Render, Railway, un VPS…), avec un nom
de domaine en **https**. Aucune installation de paquet n'est nécessaire.

## Données

Tout est enregistré dans `data/base.json` (créé automatiquement).
**Sauvegardez ce fichier régulièrement.** Les mots de passe y sont chiffrés (scrypt).

## Fichiers

```
server.js            serveur (API, comptes, temps réel) — sans dépendance
config.example.json  modèle de configuration (copié en config.json au 1er lancement)
demarrer.bat         lanceur Windows
public/              interface : index.html, app.css, app.js, logo.png, icone.png
data/                base de données (créée au premier lancement)
```
