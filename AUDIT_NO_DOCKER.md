# Audit - Digital Impact V4.5.0 Local sans Docker

## Changements appliques
- demarrage one-click converti en mode local integre sans dependance Docker
- synchronisation du mot de passe admin via FORCE_BOOTSTRAP_ADMIN_SYNC=true
- detection automatique du mode routing:
  1. OSRM_URL si fourni
  2. service local natif sur http://127.0.0.1:5000
  3. fallback vers https://router.project-osrm.org
  4. sinon rendu brut avec segmentation GPS
- README, START_LOCAL et fichiers .env mis a jour pour le nouveau mode sans Docker
- banniere `start-local.js` corrigee sur la version 4.5.0

## Verification effectuee
- syntax check OK:
  - scripts/start-oneclick.js
  - scripts/start-local.js
  - src/app.js
  - src/osrm.js
- tests Node.js: 21/21 pass

## Limite assumee
- la partie application est locale 100%
- le snap-to-road n est local 100% que si un OSRM natif existe deja sur la machine ou si OSRM_URL pointe vers un service local
- sans OSRM local, le launcher bascule vers un service OSRM public si internet disponible
