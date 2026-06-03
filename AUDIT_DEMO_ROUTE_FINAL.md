# Audit - Demo / routing fixes

## Correctifs appliqués
- Suppression du rendu local brut pendant le suivi GPS/démo quand le trajet est rechargé côté serveur.
- Rechargement du trajet après chaque `track:update` pour afficher la géométrie serveur au lieu d'une polyline client cassée.
- Ajout d'un indicateur `matched` dans les payloads `/api/me/route` et `/api/admin/route/:userId`.
- Simplification des points avant appel au provider de routage pour éviter les zigzags dus aux waypoints trop denses.
- Réduction des chunks ORS et routage sur ancres simplifiées.
- Nouveau trajet de démo plus dense et plus stable visuellement.

## Vérifications
- `npm test` : 23/23 OK
- `node --check src/osrm.js` : OK
- `node --check src/app.js` : OK
- `node --check public/app.js` : OK
