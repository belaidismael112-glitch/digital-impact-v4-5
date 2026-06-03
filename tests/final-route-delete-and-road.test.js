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
function turnCount(points) {
  let turns = 0;
  const stride = points.length > 80 ? 8 : 1;
  for (let i = 2; i < points.length; i += stride) {
    const a = points[i - 2];
    const b = points[i - 1];
    const c = points[i];
    const v1 = [b.lat - a.lat, b.lng - a.lng];
    const v2 = [c.lat - b.lat, c.lng - b.lng];
    const n1 = Math.hypot(v1[0], v1[1]);
    const n2 = Math.hypot(v2[0], v2[1]);
    if (!n1 || !n2) continue;
    const cos = Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / (n1 * n2)));
    const angle = Math.acos(cos) * 180 / Math.PI;
    if (angle > 18) turns += 1;
  }
  return turns;
}
async function startApp(t) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'di-clear-route-'));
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
      ROUTING_PROVIDER: 'raw'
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
function seedRoute(instance, user) {
  const now = new Date().toISOString();
  const trip = {
    id: `trip-${Date.now()}`,
    userId: user.id,
    username: user.username,
    fullName: user.fullName,
    source: 'demo',
    status: 'completed',
    startedAt: now,
    endedAt: now,
    departure: { lat: 36.80543, lng: 10.18128, accuracy: 4, capturedAt: now },
    arrival: { lat: 36.80536, lng: 10.18486, accuracy: 4, capturedAt: now },
    pointsCount: 2,
    ignoredPoints: 0,
    distanceMeters: 400,
    averageSpeedKmh: 10,
    gpsQuality: 100,
    closeReason: 'completed'
  };
  instance.store.db.tripSessions.push(trip);
  instance.store.db.history.push(
    { id: 'p1', tripId: trip.id, userId: user.id, username: user.username, fullName: user.fullName, lat: trip.departure.lat, lng: trip.departure.lng, accuracy: 4, source: 'demo', status: 'active', capturedAt: now },
    { id: 'p2', tripId: trip.id, userId: user.id, username: user.username, fullName: user.fullName, lat: trip.arrival.lat, lng: trip.arrival.lng, accuracy: 4, source: 'demo', status: 'completed', capturedAt: now }
  );
  return trip;
}

test('demo GPS route is a street itinerary, not a building shortcut', async () => {
  const demo = await buildDemoMatchedRoute({ routingEnabled: false, demoRequireRealRouter: false });
  const points = flatten(demo.segments);
  assert.ok(points.length > 220, 'demo must be dense and smooth');
  const direct = haversineMeters(points[0], points[points.length - 1]);
  const length = lengthMeters(points);
  assert.ok(direct > 150, 'D and A must be meaningfully separated');
  assert.ok(length / direct > 1.20, 'route must contain the Rue de Marseille -> Rue El Fath turn rather than a straight D-A building shortcut');
  assert.ok(turnCount(DEMO_ROUTE_ANCHORS) >= 1, 'route must include the real street junction turn');
});

test('user can erase the displayed trajet from local history', async (t) => {
  const { instance, baseUrl } = await startApp(t);
  const session = await login(baseUrl, 'user', 'User12345!');
  const user = instance.store.db.users.find((u) => u.username === 'user');
  seedRoute(instance, user);
  const response = await fetch(`${baseUrl}/api/me/route/clear`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.token}` }
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(instance.store.db.history.filter((entry) => entry.userId === user.id).length, 0);
  assert.equal(instance.store.db.tripSessions.filter((trip) => trip.userId === user.id).length, 0);
});

test('admin can erase a selected agent trajet', async (t) => {
  const { instance, baseUrl } = await startApp(t);
  const session = await login(baseUrl, 'admin', 'DigitalImpactAdmin!2026');
  const user = instance.store.db.users.find((u) => u.username === 'user');
  seedRoute(instance, user);
  const response = await fetch(`${baseUrl}/api/admin/route/${user.id}/clear`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.token}` }
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(instance.store.db.history.filter((entry) => entry.userId === user.id).length, 0);
  assert.equal(instance.store.db.tripSessions.filter((trip) => trip.userId === user.id).length, 0);
});

test('frontend exposes route erase controls on side panel and map', () => {
  const html = fs.readFileSync(path.join(projectRoot, 'public', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(projectRoot, 'public', 'app.js'), 'utf8');
  assert.match(html, /id="clearRouteBtn"/);
  assert.match(app, /data-map-action="clear-route"/);
  assert.match(app, /async function clearRoute\(\)/);
});
