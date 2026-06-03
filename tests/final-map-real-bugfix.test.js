const test = require('node:test');
const assert = require('node:assert/strict');
const { buildDemoMatchedRoute } = require('../src/osrm');
const { haversineMeters } = require('../src/tracking');

function flatten(segments) {
  return (segments || []).flatMap((s) => Array.isArray(s) ? s : []);
}
function lengthMeters(points) {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) total += haversineMeters(points[i - 1], points[i]);
  return total;
}
function maxLegMeters(points) {
  let max = 0;
  for (let i = 1; i < points.length; i += 1) max = Math.max(max, haversineMeters(points[i - 1], points[i]));
  return max;
}

test('final map fix: demo route is local-continuous and has no city-wide diagonal', async () => {
  const demo = await buildDemoMatchedRoute({ routingEnabled: false, demoRequireRealRouter: false });
  const points = flatten(demo.segments);
  assert.equal(demo.provider, 'local-demo');
  assert.ok(points.length > 100, 'demo route is densified enough for smooth movement');
  assert.ok(lengthMeters(points) < 4500, 'demo route remains a local operational trip, not a city-wide diagonal');
  assert.ok(maxLegMeters(points) < 30, 'no visible jumps between demo playback points');
});

test('final map fix: demo departure and arrival are stable and different', async () => {
  const demo = await buildDemoMatchedRoute({ routingEnabled: false, demoRequireRealRouter: false });
  const points = flatten(demo.segments);
  const departure = points[0];
  const arrival = points[points.length - 1];
  assert.ok(haversineMeters(departure, arrival) > 150, 'D and A represent a real completed street trajectory');
  assert.ok(haversineMeters(departure, arrival) < 3000, 'D/A are not snapped to unrelated distant locations');
});

test('final map fix: frontend sends demoStart and demoEnd so backend cannot append to old trips', () => {
  const source = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public', 'app.js'), 'utf8');
  assert.match(source, /demoStart:\s*true/);
  assert.match(source, /demoEnd:\s*isLast/);
  assert.match(source, /state\.currentStatus\s*=\s*'active'/);
});

test('final map fix: backend closes old trip on demoStart and saves final demo point before closing', () => {
  const source = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'src', 'app.js'), 'utf8');
  assert.match(source, /if \(demoStart\) \{\s*closeTripForUser\(user, 'demo-restart'\)/s);
  assert.match(source, /const savePoint = \(user\.status !== 'pause' \|\| demoEnd\)/);
  assert.match(source, /if \(demoEnd\) \{\s*closeTripForUser\(user, 'completed'\)/s);
});
