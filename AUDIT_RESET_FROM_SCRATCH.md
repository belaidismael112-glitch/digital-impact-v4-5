Digital Impact V4.5.0 - reset from scratch

Fixes applied:
- reset packaged database to empty state (no persisted sessions, users will be bootstrapped cleanly)
- clear persisted server sessions on startup to avoid stale browser/server session mismatch
- changed browser storage key to include origin to avoid cross-version session collisions
- added /api/demo/route endpoint that builds a matched demo route from routing provider
- changed frontend demo mode to animate along provider geometry instead of hardcoded zigzag points
- existing tracking and route APIs kept intact

Checks run:
- node --test tests/*.test.js => 23/23 pass
- node -c public/app.js
- node -c src/app.js
- node -c src/osrm.js
