# Fix demo tracker — stable path

Corrections appliquées:

1. Le trajet demo ne réutilise plus les terminaux d'un ancien trajet actif lors de la préparation du playback.
   - `normalizeContinuousRouteSegments(..., { injectTripTerminals: false })` est utilisé au démarrage demo.
   - Cela évite les diagonales et les départs aléatoires quand une ancienne position GPS existe encore en mémoire UI.

2. Le playback demo est maintenant échantillonné par distance réelle le long de la route, pas par index du tableau.
   - Le tracker avance à cadence régulière sur la géométrie affichée.
   - Les virages et les petits segments ne provoquent plus de sauts visuels.

3. Le marker utilisateur est créé/déplacé immédiatement côté frontend pendant le demo.
   - L'affichage n'attend plus seulement le retour socket/serveur.
   - Le tracker colle mieux au chemin visible dès la première position.

4. Ajout de tests de régression.
   - Vérifie la densité du chemin demo.
   - Vérifie que l'ancien départ GPS n'est pas injecté au demo.
   - Vérifie que le serveur sample par distance.

Validation:

- `node --check public/app.js`
- `node --check src/app.js`
- `npm test` → 517 tests OK

Route demo locale mesurée:

- provider: `local-demo`
- segments: 1
- points: 281
- longueur: environ 541 m
- plus grand saut entre deux points: environ 2 m
