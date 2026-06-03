const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDigitalImpactApp } = require('../src/app');
const { buildDemoMatchedRoute, DEMO_ROUTE_ANCHORS } = require('../src/osrm');
const { haversineMeters } = require('../src/tracking');

const projectRoot = path.resolve(__dirname, '..');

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
async function startApp(t) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'di-demo-road-'));
  const dbFile = path.join(tempDir, 'db.json');
  const instance = await createDigitalImpactApp({
    rootDir: projectRoot,
    envOverrides: {
      HOST: '127.0.0.1',
      PORT: '0',
      DB_FILE: dbFile,
      DATA_DIR: tempDir,
      ALLOW_LAN_ORIGINS: 'false',
      DB_DRIVER: 'json',
      ADMIN_PASSWORD: 'DigitalImpactAdmin!2026',
      DEFAULT_AGENT_PASSWORD: 'User12345!',
      ROUTING_PROVIDER: 'ors',
      ORS_API_KEY: 'fake-key-that-must-not-be-used-by-demo'
    }
  });
  await new Promise((resolve) => instance.server.listen(0, '127.0.0.1', resolve));
  const { port } = instance.server.address();
  t.after(async () => {
    await instance.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });
  return { instance, baseUrl: `http://127.0.0.1:${port}` };
}
async function login(baseUrl, username, password) {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  });
  assert.equal(response.status, 200);
  return response.json();
}


test('demo Rue de Marseille lane follows the visible street centre and turns on Rue El Fath', async () => {
  const firstStreetAnchors = DEMO_ROUTE_ANCHORS.slice(0, 5);
  assert.ok(firstStreetAnchors.length >= 5);
  for (let index = 1; index < firstStreetAnchors.length; index += 1) {
    assert.ok(firstStreetAnchors[index].lat > firstStreetAnchors[index - 1].lat, 'first lane must advance north');
    assert.ok(firstStreetAnchors[index].lng < firstStreetAnchors[index - 1].lng, 'first lane must follow Rue de Marseille slant, not a building edge');
  }
  assert.ok(firstStreetAnchors[0].lng >= 10.18158 && firstStreetAnchors[0].lng <= 10.18162, 'departure is on the Rue de Marseille road centre');
  assert.ok(firstStreetAnchors[2].lng >= 10.18152 && firstStreetAnchors[2].lng <= 10.18156, 'early visible playback is in the middle of Rue de Marseille');
  assert.ok(firstStreetAnchors[4].lat >= 36.80583 && firstStreetAnchors[4].lat <= 36.80587, 'the first turn is at the Rue El Fath junction, not above buildings');

  const demo = await buildDemoMatchedRoute({ routingEnabled: false, demoRequireRealRouter: false });
  const route = flatten(demo.segments);
  const firstStreetMeters = 75;
  let walked = 0;
  const firstStreet = [route[0]];
  for (let i = 1; i < route.length && walked < firstStreetMeters; i += 1) {
    walked += haversineMeters(route[i - 1], route[i]);
    firstStreet.push(route[i]);
  }
  assert.ok(firstStreet.length > 70, 'first Rue de Marseille section must be smooth');
  assert.ok(firstStreet.every((point) => point.lng >= 10.18148 && point.lng <= 10.18161), 'first street section must stay inside the screenshot road-centre corridor');
});

test('demo GPS ignores ORS even when ORS key exists, to avoid false distant snapping', async () => {
  const demo = await buildDemoMatchedRoute({ routingEnabled: false, routingProvider: 'ors', orsApiKey: 'fake-key', demoRequireRealRouter: false });
  const points = flatten(demo.segments);
  assert.equal(demo.provider, 'local-demo');
  assert.ok(points.length >= 220, 'demo must be dense enough for smooth movement');
  assert.ok(lengthMeters(points) < 1600, 'demo must stay a short local operational route, not a city-wide diagonal');
  assert.ok(maxLegMeters(points) <= 9, 'demo route must not have visible jumps between points');
});

test('active demo trip endpoint returns only current-session progress, never old/future geometry', async (t) => {
  const { instance, baseUrl } = await startApp(t);
  const session = await login(baseUrl, 'user', 'User12345!');
  const user = instance.store.db.users.find((u) => u.username === 'user');
  const demo = await buildDemoMatchedRoute({ routingEnabled: false, demoRequireRealRouter: false });
  const route = flatten(demo.segments);
  const startedAt = new Date().toISOString();
  instance.store.db.tripSessions.push({
    id: 'demo-test-trip',
    userId: user.id,
    username: user.username,
    fullName: user.fullName,
    source: 'demo',
    status: 'active',
    startedAt,
    endedAt: null,
    departure: { ...route[0], accuracy: 4, capturedAt: startedAt },
    arrival: null,
    pointsCount: 2,
    ignoredPoints: 0,
    distanceMeters: 20,
    averageSpeedKmh: 3,
    gpsQuality: 100,
    lastPointAt: startedAt,
    closeReason: null
  });
  instance.store.db.history.push({ id: 'old-demo', tripId: 'old-demo-trip', userId: user.id, username: user.username, fullName: user.fullName, lat: 36.90, lng: 10.10, accuracy: 4, source: 'demo', status: 'completed', capturedAt: new Date(Date.now() - 100000).toISOString() });
  instance.store.db.history.push({ id: 'h1', tripId: 'demo-test-trip', userId: user.id, username: user.username, fullName: user.fullName, ...route[0], accuracy: 4, source: 'demo', status: 'active', capturedAt: startedAt });
  instance.store.db.history.push({ id: 'h2', tripId: 'demo-test-trip', userId: user.id, username: user.username, fullName: user.fullName, ...route[10], accuracy: 4, source: 'demo', status: 'active', capturedAt: new Date(Date.now() + 1000).toISOString() });
  const response = await fetch(`${baseUrl}/api/me/route`, { headers: { Authorization: `Bearer ${session.token}` } });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.route.source, 'local-demo-progress');
  assert.equal(body.route.matched, false);
  assert.equal(body.trip.source, 'demo');
  const returned = flatten(body.route.segments);
  assert.equal(returned.length, 2, 'active demo displays D -> current progress only');
  assert.ok(lengthMeters(returned) < 120);
});

test('frontend keeps D marker tied to trip departure only and hides A during active trip', () => {
  const source = fs.readFileSync(path.join(projectRoot, 'public', 'app.js'), 'utf8');
  assert.match(source, /Production invariant: D is the session departure only/);
  assert.match(source, /point = trip\.departure \|\| state\.routeLockedDeparture \|\| null/);
  assert.match(source, /point = \(trip\.status && trip\.status !== 'active'\) \? \(trip\.arrival \|\| null\) : null/);
});
