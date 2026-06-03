# Demo GPS route final screenshot fix

Issue confirmed from the user's screenshots: the demo tracker was still drawing on grey building polygons beside Rue de Marseille instead of on the street.

## Actual fix

`src/osrm.js` was corrected at `DEMO_ROUTE_ANCHORS`.

The local deterministic demo now follows only these visible street centres:

1. Rue de Marseille, starting at Rue du Luxembourg.
2. Real junction with Rue El Fath.
3. Rue El Fath, eastbound on the white street centre.

No demo point uses the previous building shortcut or the grey block corridor.

## Stability

- Demo remains fully local: `local-demo`.
- External routers are not used for demo playback.
- Demo geometry is densified at 0.8m spacing for a smooth tracker line.
- Frontend still isolates demo from real GPS and old trip terminals.

## Verification

Command run from clean project folder:

```bash
npm test
```

Result:

```text
519 tests passed
0 failed
```

Route verification:

- anchors: 9
- route points: 305
- route length: 239.82m
- direct D/A distance: 178.95m
- max point-to-point jump: 0.80m
- provider: local-demo
