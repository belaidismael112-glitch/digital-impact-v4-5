# Fix final - Demo GPS Rue de Marseille

Le screenshot utilisateur du 03/06/2026 montrait que le trajet rouge de demo GPS etait encore trace sur le cote ouest de Rue de Marseille, au-dessus des batiments/trottoirs, malgre les tests precedents.

## Correction appliquee

- Ancien axe de depart demo: `lng ~10.18178`.
- Nouvel axe de depart demo: `lng 10.18203 -> 10.18209`.
- Le debut du trajet a donc ete deplace d'environ 20-25 metres vers l'est pour rester au centre visible de Rue de Marseille.
- Le demo reste 100% local: pas de routage ORS/OSRM externe pour cette simulation.

## Fichiers modifies

- `src/osrm.js`
  - correction des 7 premiers `DEMO_ROUTE_ANCHORS` sur Rue de Marseille.
- `tests/demo-playback-stability-regression.test.js`
  - mise a jour du test pour verifier le nouvel axe route-centre.
- `tests/final-demo-road-logic.test.js`
  - nouveau test anti-regression qui refuse l'ancien axe west/buildings.

## Verification

Commande executee:

```bash
npm test
```

Resultat:

- Tests: 519
- Pass: 519
- Fail: 0

Mesures demo:

- Provider: `local-demo`
- Points route: 325
- Longueur route: ~630 m
- Plus grand saut entre points: ~2 m
- Point 26: `lat 36.8056035, lng 10.18204`, donc sur le nouvel axe Rue de Marseille.
