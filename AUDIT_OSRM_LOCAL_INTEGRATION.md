# Audit OSRM local integration

## Résumé
Cette version corrige deux points bloquants du projet Digital Impact V4.5.0:
- synchronisation fiable du mot de passe admin bootstrap en mode one-click local
- intégration d'un service de route local OSRM pour afficher un trajet mémorisé plus réaliste côté agent et côté admin

## Modifications principales
- ajout de `src/osrm.js` pour interroger un service OSRM local (`match` service) avec repli automatique vers les segments bruts
- ajout des endpoints:
  - `GET /api/me/route`
  - `GET /api/admin/route/:userId`
- correction `ensureAdminUser()` avec `FORCE_BOOTSTRAP_ADMIN_SYNC=true` pour resynchroniser le hash admin avec le mot de passe généré par le launcher
- mise à jour frontend (`public/app.js`) pour:
  - charger le trajet côté serveur
  - afficher le trajet avec halo, marqueurs début/fin et auto-fit
  - permettre au superviseur d'afficher le trajet de l'utilisateur sélectionné
- extension `docker-compose.yml` avec un service `osrm`
- extension `scripts/start-oneclick.js` pour:
  - télécharger la carte OSM Tunisie
  - lancer `osrm-extract`, `osrm-partition`, `osrm-customize`
  - démarrer ensuite la pile applicative complète

## Tests exécutés
- `npm test`
- résultat: `21/21` tests pass

## Limite vérifiée honnêtement
Dans cet environnement de travail, le téléchargement réseau direct depuis Geofabrik a échoué à cause d'une résolution DNS indisponible. Les scripts sont prêts pour le poste local de l'utilisateur, mais la préparation complète OSRM (download + preprocess) n'a pas pu être exécutée ici de bout en bout.

## Fichiers touchés
- `src/app.js`
- `src/config.js`
- `src/osrm.js`
- `public/app.js`
- `docker-compose.yml`
- `scripts/oneclick-lib.js`
- `scripts/start-oneclick.js`
- `.env.example`
- `.env.production.example`
- `tests/smoke.test.js`
- `tests/osrm.test.js`
