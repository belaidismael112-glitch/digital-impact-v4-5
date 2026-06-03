# Fix demo GPS - route sur la vraie rue

## Problème constaté
La capture montre que les 23 premiers points de la démo GPS montaient en diagonale à côté de Rue de Marseille, visuellement sur des bâtiments/blocs, au lieu de rester sur l'axe de la route.

## Correction appliquée
- Remplacement des anciens points `DEMO_ROUTE_ANCHORS` qui formaient une diagonale.
- Nouveau trajet local verrouillé sur les axes visibles des rues :
  - départ sur le centre de Rue de Marseille,
  - montée nord sur Rue de Marseille,
  - virage à droite sur la rue transversale,
  - continuation par les jonctions suivantes.
- La démo reste 100% locale (`local-demo`) et ne dépend pas de ORS/OSRM ni d'internet.
- Le sampling reste basé sur la distance pour un mouvement stable.

## Vérifications
- `npm test` : 518 / 518 tests OK.
- API `/api/demo/route` : OK.
- Source route : `local-demo`.
- Points route : 335.
- Points playback : 146.
- Plus grand saut entre points route : environ 2 m.
- Point 23 de playback : reste sur Rue de Marseille (`lng` ~ 10.18180), plus de diagonale bâtiment.
- Nouveau test ajouté : `demo starts on Rue de Marseille road centre instead of a building diagonal`.
