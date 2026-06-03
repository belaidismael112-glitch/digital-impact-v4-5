const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildDemoMatchedRoute, DEMO_ROUTE_ANCHORS } = require('../src/osrm');
const { haversineMeters } = require('../src/tracking');

function flatten(segments) {
  return (segments || []).flatMap((segment) => Array.isArray(segment) ? segment : []);
}

function maxLegMeters(points) {
  let max = 0;
  for (let index = 1; index < points.length; index += 1) {
    max = Math.max(max, haversineMeters(points[index - 1], points[index]));
  }
  return max;
}

test('demo route geometry is dense enough for a smooth tracker path', async () => {
  const demo = await buildDemoMatchedRoute({ routingEnabled: false, demoRequireRealRouter: false });
  const route = flatten(demo.segments);
  assert.ok(route.length > 250, 'demo path must be dense and deterministic');
  assert.ok(maxLegMeters(route) <= 3, 'demo geometry must not contain visible jumps');
});



test('demo follows Rue de Marseille then Rue El Fath, never the building shortcut', async () => {
  const demo = await buildDemoMatchedRoute({ routingEnabled: false, demoRequireRealRouter: false });
  const route = flatten(demo.segments);
  assert.ok(route.length > 220, 'demo route must contain dense road-centre points');

  const rueMarseille = DEMO_ROUTE_ANCHORS.slice(0, 5);
  const rueElFath = DEMO_ROUTE_ANCHORS.slice(4);
  assert.ok(Math.abs(DEMO_ROUTE_ANCHORS[0].lng - 10.181597397) < 0.00002, 'D is on Rue de Marseille centre, not the grey building strip');
  assert.ok(Math.abs(DEMO_ROUTE_ANCHORS[4].lat - 36.805849106) < 0.00002, 'the turn is at the visible Rue El Fath junction');
  assert.ok(Math.abs(DEMO_ROUTE_ANCHORS[DEMO_ROUTE_ANCHORS.length - 1].lng - 10.183321194) < 0.00002, 'A stays on Rue El Fath centre');

  for (let index = 1; index < rueMarseille.length; index += 1) {
    assert.ok(rueMarseille[index].lat >= rueMarseille[index - 1].lat - 0.00001, 'Rue de Marseille section must advance north on the road');
    assert.ok(rueMarseille[index].lng <= rueMarseille[index - 1].lng + 0.000015, 'Rue de Marseille section follows the road slant, not a vertical wall edge');
    assert.ok(rueMarseille[index].lng >= 10.18148 && rueMarseille[index].lng <= 10.18161, 'Rue de Marseille points stay inside the street corridor');
  }

  for (let index = 1; index < rueElFath.length; index += 1) {
    assert.ok(rueElFath[index].lng > rueElFath[index - 1].lng, 'Rue El Fath section must move east along the street');
    assert.ok(rueElFath[index].lat >= rueElFath[index - 1].lat - 0.00002, 'Rue El Fath section follows the visible street grade');
  }
});

test('frontend demo planning does not prepend the previous trip departure', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  assert.match(source, /injectTripTerminals = options\.injectTripTerminals !== false/);
  assert.match(source, /\{ injectTripTerminals: false \}/);
  assert.match(source, /previous GPS trip can be prepended before the demo starts/);
});

test('server samples demo playback by distance, not by arbitrary array index', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  assert.match(source, /Playback must advance along the route by distance, not by array index/);
  assert.match(source, /const spacingMeters = Math\.max\(4, Math\.min\(9, totalLength \/ 145\)\)/);
  assert.match(source, /while \(walked \+ leg >= distanceTarget\)/);
});
