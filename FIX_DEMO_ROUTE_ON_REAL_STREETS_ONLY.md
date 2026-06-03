# Fix demo GPS: route only on visible streets

The previous demo route was wrong because the GPS polyline turned above the real junction and crossed buildings/blocks. The fix changes the local demo anchors so the trajectory is:

1. Avenue de Paris road centre from the lower D marker.
2. Turn at the real Rue El Fath junction.
3. Continue east on the Rue El Fath road centre.

No demo point is routed through the previous building shortcut. The demo still uses `local-demo`, so it does not depend on ORS/OSRM/internet and cannot snap to a wrong road from an external service.

Verification:

- `npm test`: 519/519 passed.
- Demo anchors: 11.
- Densified demo geometry: 443 points.
- Maximum gap between adjacent demo points: about 2 metres.
- Route length: about 876 metres.
- Regression tests now check that the first turn is at Rue El Fath, not above buildings.

After installing this ZIP, stop the old running server completely and start this copy. In the browser use Ctrl+F5 and click Effacer once to remove any old visual trajet.
