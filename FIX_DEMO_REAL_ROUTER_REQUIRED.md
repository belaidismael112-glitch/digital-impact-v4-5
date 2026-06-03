# Fix demo GPS: real road router required

The previous demo was wrong because it still depended on a hand-drawn local polyline. Even when the points were moved, the line could still pass over buildings because it was not calculated from the real road graph.

## What changed

- `src/osrm.js` now builds the demo route with a real OSRM `route/v1` request.
- `DEMO_OSRM_URL` is configured by default to `https://router.project-osrm.org` for the demo.
- `DEMO_REQUIRE_REAL_ROUTER=true` means the app refuses to draw a fake demo route when OSRM is unavailable.
- If OSRM fails, `/api/demo/route` returns an error instead of drawing a line on buildings.
- Docker/production can use a local OSRM service with `DEMO_OSRM_URL=http://osrm:5000` or `http://127.0.0.1:5000`.
- Tests were updated to check that the required demo path can be supplied by an OSRM road graph.

## Important operational note

A vehicle can only follow the real map if the app has access to real road-network routing data. For a 100% reliable offline production setup, run a local OSRM server with Tunisia/Tunis OpenStreetMap data and set:

```env
DEMO_OSRM_URL=http://127.0.0.1:5000
DEMO_REQUIRE_REAL_ROUTER=true
DEMO_ALLOW_MANUAL_FALLBACK=false
```

Without internet or a local OSRM service, the demo will show a routing error. This is intentional: no more fake building shortcuts.

## Verification

`npm test` passed: 519/519.
