# Digital Impact V4.5.0 - Local sans Docker

Plateforme locale de suivi geographique temps reel, supervision et messagerie operationnelle.

## Ce que livre cette version

Cette archive est preparee pour un **demarrage local direct sans Docker** :
- le launcher demarre l application en **mode local integre**
- l URL locale et les identifiants admin sont ecrits dans `RUNNING_LOCAL_PRODUCTION.txt`
- si un service OSRM local existe deja sur `http://127.0.0.1:5000`, il est utilise automatiquement
- demo GPS: la trajectoire est calculee par un vrai routeur OSRM (`DEMO_OSRM_URL`) et aucun faux trajet n est dessine si le routeur est indisponible
- quand le navigateur le permet, l interface s ouvre en **fenetre de type application**

## Demarrage

### Windows
Double-cliquer sur `start.bat`

### Linux
```bash
chmod +x start.sh
./start.sh
```

### macOS
Double-cliquer sur `start.command`

## Arret et statut
- `stop.bat` / `stop.sh` / `stop.command` : arret propre
- `status.bat` / `status.sh` / `status.command` : etat courant

## Installation d un raccourci desktop
- `install-desktop.bat` / `install-desktop.sh` / `install-desktop.command`
- `uninstall-desktop.bat` / `uninstall-desktop.sh` / `uninstall-desktop.command`

## Identifiants admin

Au premier lancement, le launcher cree automatiquement des secrets locaux dans `.runtime/oneclick-secrets.json`.
Le fichier `RUNNING_LOCAL_PRODUCTION.txt` rappelle :
- l URL locale
- l identifiant admin
- le mot de passe admin
- le mode de routing detecte

## Mode routing

Trajets reels memorises :
1. `OSRM_URL` si tu le fournis dans l environnement
2. `http://127.0.0.1:5000` si tu as deja un OSRM local natif
3. sinon trajet brut avec segmentation et filtres GPS

Demo GPS :
- `DEMO_OSRM_URL=https://router.project-osrm.org` par defaut pour suivre le graphe routier reel.
- En production/offline fiable, remplace `DEMO_OSRM_URL` par ton OSRM local, par exemple `http://127.0.0.1:5000`.
- `DEMO_REQUIRE_REAL_ROUTER=true`: si le routeur ne repond pas, la demo affiche une erreur au lieu de tracer une ligne sur les batiments.

## Prerequis
- Node.js 18+
- pour une demo 100% fiable hors-ligne: OSRM local avec les donnees OSM de Tunis/Tunisie

## Tests
```bash
npm test
```
