Digital Impact V4.5 - Correctif final demo/routing

Correctifs appliques:
- routage ORS en mode pairwise (chaque troncon est calcule entre deux ancres au lieu de forcer toutes les positions comme waypoints)
- route demo simplifiee avec ancres plus stables
- fallback brut masque pendant la demo si le provider de routage ne repond pas
- configuration locale .env pre-remplie avec admin + ORS

Verification:
- npm test: 23/23 OK
- node --check src/osrm.js: OK
- node --check public/app.js: OK
