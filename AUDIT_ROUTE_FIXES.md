# Audit - Corrections demo / trajet / routing

Date: 2026-03-22

## Corrections appliquees
- Ajout d'un provider de routage configurable:
  - `ROUTING_PROVIDER=ors`
  - `ROUTING_BASE_URL`
  - `ORS_API_KEY`
  - `ORS_PROFILE`
- Conservation du support OSRM local existant.
- Fallback propre vers le trajet brut si aucun provider n'est disponible.
- Rechargement automatique du trajet memorise apres les updates socket (`track:self`, `track:broadcast`, `presence:update`).
- Trajet demo remplace par un circuit plus long et plus regulier pour eviter l'effet de saut visuel.
- Rendu du trajet renforce sur la carte (halo clair + ligne principale plus visible).
- Documentation `.env` et `START_LOCAL.txt` mise a jour pour recommander openrouteservice comme API gratuite pour la demo.

## Verification
- `npm test` -> 23/23 OK
- `node -c src/app.js` -> OK
- `node -c src/config.js` -> OK
- `node -c src/osrm.js` -> OK
- `node -c public/app.js` -> OK

## Limite connue
- L'API openrouteservice necessite une cle `ORS_API_KEY` fournie par l'utilisateur pour le routage reel via internet.
- Sans cle, l'application reste fonctionnelle mais affiche le trajet brut/fallback.
