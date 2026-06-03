# Correction demo GPS - centre réel du kayas

Date: 2026-06-03

## Problème constaté
Dans les captures, le trajet demo GPS ne passait pas au milieu de la route: il suivait une ligne verticale trop à droite, sur le bord/trottoir de l'axe Avenue de Paris.

La correction précédente avait déplacé tout le début du trajet sur une longitude fixe. C'était encore faux, parce que la route visible n'est pas parfaitement verticale: son centre descend en diagonale. Le bas est plus à l'est, puis le centre de la route se déplace vers l'ouest en montant.

## Correction appliquée
Le début de `DEMO_ROUTE_ANCHORS` dans `src/osrm.js` suit maintenant le centre incliné de la route:

- Départ: `36.80518, 10.18203`
- Point 1: `36.80545, 10.18198`
- Point 2: `36.80574, 10.18190`
- Point 3: `36.80604, 10.18182`
- Point 4: `36.80634, 10.18175`
- Point 5: `36.80662, 10.18168`
- Jonction haute: `36.80684, 10.18163`

Donc le trajet n'est plus une ligne verticale sur le bord: il glisse progressivement vers la gauche comme le centre réel du kayas visible dans la carte.

## Protections ajoutées
Deux tests protègent cette correction:

- `demo starts on the slanted Avenue de Paris road centre, not on the edge or sidewalk`
- `demo Avenue de Paris lane follows the slanted visible road centre, not the edge`

Ils refusent un retour à une longitude verticale fixe.

## Vérification
- `npm test`: 519/519 OK
- `/api/demo/route`: OK
- provider: `local-demo`
- route points: 346
- playback points: 146
- max leg: ~2 m
- playback point 12: `36.80567348904541, 10.181918347849543`

## Important après installation
Fermer l'ancien serveur, lancer cette nouvelle version, puis dans le navigateur faire `Ctrl + F5` et cliquer `Effacer` si un ancien trajet reste affiché en cache.
