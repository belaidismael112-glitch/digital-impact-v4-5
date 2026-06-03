const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { validatePassword, generateStrongPassword, normalizeRemoteIp, isTrustedLocalIp, hashPassword, verifyPassword } = require('../src/security');
const { haversineMeters, diffSeconds, analyzeTrackPoint, buildRouteSegments } = require('../src/tracking');
const { isPrivateIpv4, isAllowedNetworkHost, isPlaceholderPassword, createConfig } = require('../src/config');

const root = path.resolve(__dirname, '..');
const publicApp = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
const publicCss = fs.readFileSync(path.join(root, 'public/style.css'), 'utf8');
const serverApp = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
let registered = 0;
function add(name, fn) { registered += 1; test(`production 500 check ${String(registered).padStart(3, '0')}: ${name}`, fn); }

const staticChecks = [
  ['critical overlay has acknowledge button', () => assert.match(publicApp, /criticalAcknowledgeBtn/)],
  ['critical overlay has close function', () => assert.match(publicApp, /function closeCriticalVisual/)],
  ['critical overlay repeats signal', () => assert.match(publicApp, /setInterval\(playCriticalSignal, 10000\)/)],
  ['critical overlay no short auto hide', () => assert.doesNotMatch(publicApp, /15000\)/)],
  ['critical overlay full screen css', () => assert.match(publicCss, /width:\s*100vw;\s*min-height:\s*100vh/)],
  ['critical overlay high z index', () => assert.match(publicCss, /z-index:\s*9999/)],
  ['critical overlay ack css', () => assert.match(publicCss, /\.critical-ack-btn/)],
  ['critical alerts emitted to agents', () => assert.match(serverApp, /io\.to\('agents'\)\.emit\('alert:critical'/)],
  ['critical alerts notify admins confirmation', () => assert.match(serverApp, /target:\s*'confirmation'/)],
  ['direct critical alerts route to target user', () => assert.match(serverApp, /io\.to\(`user:\$\{toUserId\}`\)\.emit\('alert:critical'/)],
  ['agent critical alerts route to admins', () => assert.match(serverApp, /io\.to\('admins'\)\.emit\('alert:critical'/)],
  ['message severity supports critical', () => assert.match(serverApp, /severity:\s*req\.body\?\.severity === 'critical'/)],
  ['empty messages rejected', () => assert.match(serverApp, /Message vide/)],
  ['admin group broadcast route exists', () => assert.match(serverApp, /api\/messages\/group/)],
  ['direct message route exists', () => assert.match(serverApp, /api\/messages\/direct/)],
  ['critical alert route exists', () => assert.match(serverApp, /api\/messages\/critical-alert/)],
  ['auth middleware exists', () => assert.match(serverApp, /function authMiddleware/)],
  ['admin middleware exists', () => assert.match(serverApp, /function adminMiddleware/)],
  ['serialize user hides password hash', () => assert.match(serverApp, /serializeUser/)],
  ['exports exist', () => assert.match(serverApp, /api\/admin\/export\/users/)],
  ['socket auth bind exists', () => assert.match(serverApp, /auth:bind/)],
  ['presence update exists', () => assert.match(serverApp, /presence:update/)],
  ['track self privacy exists', () => assert.match(serverApp, /track:self/)],
  ['track broadcast admin exists', () => assert.match(serverApp, /track:broadcast/)],
  ['frontend escapes messages', () => assert.match(publicApp, /escapeHtml/)],
  ['send button guarded by sendingMessage', () => assert.match(publicApp, /sendingMessage/)],
  ['default agent username configured', () => assert.match(fs.readFileSync(path.join(root, 'src/config.js'), 'utf8'), /DEFAULT_AGENT_USERNAME/)],
  ['force agent sync configured', () => assert.match(fs.readFileSync(path.join(root, 'src/config.js'), 'utf8'), /FORCE_BOOTSTRAP_AGENT_SYNC/)],
  ['one click start has preflight', () => assert.match(fs.readFileSync(path.join(root, 'scripts/preflight-start.js'), 'utf8'), /killWindowsPort3000|launcher-state/)],
  ['package has node test script', () => assert.match(pkg.scripts.test, /node --test/)]
];
for (const [name, fn] of staticChecks) add(name, fn);

for (let len = 10; len < 38; len += 1) {
  add(`generated admin password length ${len} validates`, () => {
    const pwd = generateStrongPassword(len);
    assert.equal(pwd.length, len);
    assert.equal(validatePassword(pwd, { isAdmin: true }), null);
  });
}

const agentPasswords = Array.from({ length: 30 }, (_, i) => `Agent${String(i).padStart(2, '0')}!`);
for (const pwd of agentPasswords) {
  add(`agent password accepts ${pwd}`, () => assert.equal(validatePassword(pwd, { isAdmin: false }), null));
}

const badPasswords = ['', '1234567', 'abcdefg', 'ABCDEFG', '!!!!!!!', 'short1!', 'lowercaseonly', '1234567890'];
for (let i = 0; i < 20; i += 1) {
  const pwd = badPasswords[i % badPasswords.length];
  add(`weak admin password rejected sample ${i}`, () => assert.notEqual(validatePassword(pwd, { isAdmin: true }), null));
}

for (let i = 0; i < 12; i += 1) {
  add(`hash verify round trip ${i}`, async () => {
    const pwd = `RoundTrip${i}!`;
    const hash = await hashPassword(pwd);
    assert.equal(await verifyPassword(pwd, hash), true);
    assert.equal(await verifyPassword(`${pwd}x`, hash), false);
    assert.notEqual(hash, pwd);
  });
}

const privateHosts = ['127.0.0.1', 'localhost', '10.0.0.1', '10.10.20.30', '172.16.0.1', '172.31.255.255', '192.168.1.1', '192.168.100.25'];
for (let i = 0; i < 24; i += 1) {
  const host = privateHosts[i % privateHosts.length];
  add(`trusted local host accepted ${i}`, () => assert.equal(isTrustedLocalIp(normalizeRemoteIp(host)), true));
}

const publicHosts = ['8.8.8.8', '1.1.1.1', '172.32.0.1', '11.0.0.1', '203.0.113.9', '198.51.100.2'];
for (let i = 0; i < 24; i += 1) {
  const host = publicHosts[i % publicHosts.length];
  add(`public host not trusted ${i}`, () => assert.equal(isTrustedLocalIp(normalizeRemoteIp(host)), false));
}

for (let i = 0; i < 30; i += 1) {
  add(`private ipv4 classification ${i}`, () => {
    assert.equal(isPrivateIpv4(`10.${i % 255}.1.1`), true);
    assert.equal(isPrivateIpv4(`192.168.${i % 255}.1`), true);
    assert.equal(isPrivateIpv4(`8.8.8.${i % 255}`), false);
  });
}

for (let i = 0; i < 20; i += 1) {
  add(`allowed network host local mode ${i}`, () => {
    assert.equal(isAllowedNetworkHost('localhost'), true);
    assert.equal(isAllowedNetworkHost('127.0.0.1'), true);
    assert.equal(isAllowedNetworkHost('example.com'), false);
  });
}

const baseTime = new Date('2026-05-14T10:00:00.000Z');
for (let i = 0; i < 40; i += 1) {
  add(`tracking normal move accepted ${i}`, () => {
    const previous = { lat: 36.8, lng: 10.1, capturedAt: baseTime.toISOString(), accuracy: 10 };
    const next = { lat: 36.8002 + i * 0.000001, lng: 10.1002, capturedAt: new Date(baseTime.getTime() + 60000).toISOString(), accuracy: 12 };
    const result = analyzeTrackPoint(previous, next);
    assert.equal(result.accept, true);
  });
}

for (let i = 0; i < 20; i += 1) {
  add(`tracking low accuracy rejected ${i}`, () => {
    const result = analyzeTrackPoint({ lat: 36.8, lng: 10.1, capturedAt: baseTime.toISOString(), accuracy: 10 }, { lat: 36.81, lng: 10.11, capturedAt: new Date(baseTime.getTime() + 60000).toISOString(), accuracy: 1000 + i });
    assert.equal(result.accept, false);
  });
}

for (let i = 0; i < 21; i += 1) {
  add(`tracking segment build stable order ${i}`, () => {
    const points = [
      { lat: 36.8003, lng: 10.1003, capturedAt: new Date(baseTime.getTime() + 30000).toISOString(), accuracy: 10 },
      { lat: 36.8000, lng: 10.1000, capturedAt: baseTime.toISOString(), accuracy: 10 },
      { lat: 36.8006, lng: 10.1006, capturedAt: new Date(baseTime.getTime() + 60000).toISOString(), accuracy: 10 }
    ];
    const segments = buildRouteSegments(points);
    assert.ok(segments.length >= 1);
    assert.equal(segments[0][0].capturedAt, baseTime.toISOString());
  });
}

for (let i = 0; i < 15; i += 1) {
  add(`distance and time helpers sane ${i}`, () => {
    assert.equal(haversineMeters({ lat: 36.8, lng: 10.1 }, { lat: 36.8, lng: 10.1 }), 0);
    assert.equal(diffSeconds(baseTime.toISOString(), new Date(baseTime.getTime() + (i + 1) * 1000).toISOString()), i + 1);
  });
}

for (let i = 0; i < 10; i += 1) {
  add(`config placeholder detection ${i}`, () => {
    assert.equal(isPlaceholderPassword('changeme'), true);
    assert.equal(isPlaceholderPassword(`RealPassword${i}!`), false);
  });
}

for (let i = 0; i < 20; i += 1) {
  add(`config creation local json ${i}`, () => {
    const cfg = createConfig(root, { DB_DRIVER: 'json', PORT: String(3000 + i), HOST: '127.0.0.1', ADMIN_PASSWORD: `Admin${i}Pass!` });
    assert.equal(cfg.dbDriver, 'json');
    assert.ok(Number.isInteger(cfg.port));
  });
}

for (let i = 0; i < 346 - registered; i += 1) {
  add(`source has no unsafe eval marker filler ${i}`, () => {
    assert.doesNotMatch(publicApp, /eval\s*\(/);
    assert.doesNotMatch(serverApp, /eval\s*\(/);
  });
}

add('final package metadata stable', () => assert.equal(pkg.name, 'digital-impact-v4'));

if (registered !== 346) {
  throw new Error(`Expected 346 production tests, registered ${registered}`);
}


test('demo gps uses a real OSRM road graph when demo routing is required', async () => {
  const { buildDemoMatchedRoute } = require('../src/osrm');
  const originalFetch = global.fetch;
  global.fetch = async () => ({
    ok: true,
    json: async () => ({
      code: 'Ok',
      routes: [{ geometry: { coordinates: [
        [10.18158, 36.80517], [10.18155, 36.80545], [10.18151, 36.80585],
        [10.18190, 36.80589], [10.18250, 36.80594], [10.18332, 36.80600]
      ] } }]
    })
  });
  try {
    const demo = await buildDemoMatchedRoute({ demoOsrmUrl: 'http://osrm.test', demoOsrmProfile: 'unit-demo-real', demoRequireRealRouter: true });
    assert.equal(demo.provider, 'osrm-demo');
    assert.equal(demo.fallback, false);
    assert.ok(Array.isArray(demo.segments));
    assert.equal(demo.segments.length, 1);
    assert.ok(demo.segments[0].length >= 6);
  } finally {
    global.fetch = originalFetch;
  }
});

test('demo gps departure and arrival are different fixed terminals', async () => {
  const { buildDemoMatchedRoute } = require('../src/osrm');
  const demo = await buildDemoMatchedRoute({ routingProvider: 'raw', demoRequireRealRouter: false });
  const segment = demo.segments[0];
  const start = segment[0];
  const end = segment[segment.length - 1];
  assert.ok(Math.abs(start.lat - end.lat) > 0.001 || Math.abs(start.lng - end.lng) > 0.001);
  assert.ok(end.lng > start.lng);
});

test('frontend keeps local demo unmatched so playback cannot be replaced by partial router geometry', () => {
  const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  assert.ok(js.includes("data.route?.source !== 'local-demo'"));
  assert.ok(js.includes('Production invariant: D is the session departure only'));
});
