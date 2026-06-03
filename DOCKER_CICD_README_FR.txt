Digital Impact V4.5 - Docker et CI/CD
======================================

Etat de cette version
---------------------
- Dockerfile corrige: image Node 20 Alpine, npm ci --omit=dev, user non-root, healthcheck /api/health.
- docker-compose.yml corrige: PostgreSQL + app + Nginx, YAML propre, plus de bloc duplique/casse.
- OSRM Docker optionnel: par defaut Docker utilise votre OSRM Tunisie local sur http://host.docker.internal:5001.
- CI GitHub Actions ajoutee: npm test + validation docker compose + docker build.
- CD GitHub Actions ajoutee: build/push image GHCR seulement sur tag v*.*.* ou declenchement manuel.

Mode Docker simple avec OSRM local Windows deja installe
--------------------------------------------------------
1) Lancez OSRM Tunisie comme avant:
   START_OSRM_TUNISIA.bat
   ou PowerShell avec osrm-routed sur C:\osrm-tunisia\tunisia-latest.osrm

2) Copiez l'exemple d'environnement:
   copy .env.production.example .env.production

3) Lancez la stack:
   docker compose --env-file .env.production up --build

4) Ouvrez:
   http://localhost:8080

5) Login demo:
   admin / DigitalImpactAdmin!2026
   user  / User12345!

Commandes utiles
----------------
- Valider la config Docker:
  docker compose --env-file .env.production config

- Voir les logs:
  docker compose --env-file .env.production logs -f

- Arreter:
  docker compose --env-file .env.production down

Mode OSRM 100% Docker optionnel
-------------------------------
1) Mettez tunisia-latest.osm.pbf dans:
   .runtime/osrm-data/tunisia-latest.osm.pbf

2) Preparez le graphe:
   docker compose -f docker-compose.osrm-prepare.yml run --rm osrm-extract
   docker compose -f docker-compose.osrm-prepare.yml run --rm osrm-partition
   docker compose -f docker-compose.osrm-prepare.yml run --rm osrm-customize

3) Lancez app + PostgreSQL + Nginx + OSRM container:
   docker compose --env-file .env.production -f docker-compose.yml -f docker-compose.osrm.yml up --build

CI/CD GitHub
------------
- .github/workflows/ci.yml se lance sur push, pull_request et manuel.
- .github/workflows/docker-release.yml publie l'image GHCR seulement sur tag v*.*.* ou workflow_dispatch.
- Pour publier une release Docker:
  git tag v4.5.0
  git push origin v4.5.0

Notes importantes
-----------------
- Pour une video demo, gardez OSRM actif. Sinon la Demo GPS refusera de dessiner un faux trajet.
- Changez ADMIN_PASSWORD et POSTGRES_PASSWORD avant toute vraie mise en production.
- Le mode Windows start.bat reste disponible et ne depend pas de Docker.
