const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDigitalImpactApp } = require('../src/app');
const { hashPassword, verifyPassword, validatePassword, generateStrongPassword, normalizeRemoteIp, isTrustedLocalIp } = require('../src/security');
const { haversineMeters, diffSeconds, analyzeTrackPoint, buildRouteSegments } = require('../src/tracking');
const { createConfig, isAllowedNetworkHost, isPrivateIpv4, isPlaceholderPassword } = require('../src/config');

const projectRoot = path.resolve(__dirname, '..');

async function startApp(t, envOverrides = {}) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'digitalimpact-final150-'));
  const dbFile = path.join(tempDir, 'db.json');
  const instance = await createDigitalImpactApp({
    rootDir: projectRoot,
    envOverrides: {
      HOST: '127.0.0.1',
      PORT: '0',
      DB_FILE: dbFile,
      DATA_DIR: tempDir,
      DB_DRIVER: 'json',
      ALLOW_LAN_ORIGINS: 'false',
      ADMIN_PASSWORD: 'AdminFinal150!',
      DEFAULT_AGENT_USERNAME: 'user',
      DEFAULT_AGENT_PASSWORD: 'User12345!',
      FORCE_BOOTSTRAP_AGENT_SYNC: 'true',
      ...envOverrides
    }
  });
  await new Promise((resolve) => instance.server.listen(0, '127.0.0.1', resolve));
  const { port } = instance.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  t.after(async () => {
    await instance.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });
  return { instance, baseUrl };
}

async function json(responsePromise) {
  const response = await responsePromise;
  const text = await response.text();
  const body = text ? JSON.parse(text) : null;
  return { response, body, text };
}

async function login(baseUrl, username, password) {
  return json(fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  }));
}

async function get(baseUrl, pathName, token) {
  return json(fetch(`${baseUrl}${pathName}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }));
}

async function post(baseUrl, pathName, token, body) {
  return json(fetch(`${baseUrl}${pathName}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }));
}

async function patch(baseUrl, pathName, token, body) {
  return json(fetch(`${baseUrl}${pathName}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }));
}

for (const [name, password, isAdmin, shouldPass] of [
  ['agent exact minimum strong', 'User1234', false, true],
  ['agent special chars accepted', 'User123!', false, true],
  ['agent seven chars rejected', 'Usr123!', false, false],
  ['agent empty rejected', '', false, false],
  ['admin ten chars accepted', 'Admin12345', true, true],
  ['admin mixed categories accepted', 'Admin1234!', true, true],
  ['admin lowercase only rejected', 'abcdefghij', true, false],
  ['admin digits only rejected', '1234567890', true, false],
  ['admin two categories rejected', 'Adminadmin', true, false],
  ['admin nine chars rejected', 'Admin12!A', true, false],
  ['admin punctuation accepted', 'Aminfinal1!', true, true],
  ['agent unicode length accepted', 'Agenté123', false, true]
]) {
  test(`password validation: ${name}`, () => {
    const error = validatePassword(password, { isAdmin });
    assert.equal(error === null, shouldPass);
  });
}

for (let index = 0; index < 8; index += 1) {
  test(`hash round trip remains valid and salted #${index + 1}`, () => {
    const password = `RoundTrip${index}!A`;
    const first = hashPassword(password);
    const second = hashPassword(password);
    assert.notEqual(first, second);
    assert.equal(verifyPassword(password, first), true);
    assert.equal(verifyPassword(`${password}x`, first), false);
    assert.equal(verifyPassword(password, 'bad-hash'), false);
  });
}

for (let length = 10; length <= 15; length += 1) {
  test(`generated strong password length ${length} validates for admin`, () => {
    const password = generateStrongPassword(length);
    assert.equal(password.length, length);
    assert.equal(validatePassword(password, { isAdmin: true }), null);
  });
}

for (const [input, expected] of [
  ['::ffff:127.0.0.1', '127.0.0.1'],
  [' 127.0.0.1 ', '127.0.0.1'],
  ['localhost', 'localhost'],
  ['', ''],
  [null, ''],
  ['::1', '::1'],
  ['192.168.1.50', '192.168.1.50'],
  ['10.0.0.2', '10.0.0.2']
]) {
  test(`remote IP normalization: ${String(input)}`, () => {
    assert.equal(normalizeRemoteIp(input), expected);
  });
}

for (const [ip, trusted] of [
  ['127.0.0.1', true],
  ['::1', true],
  ['10.1.2.3', true],
  ['172.16.0.1', true],
  ['172.31.255.255', true],
  ['192.168.0.1', true],
  ['8.8.8.8', false],
  ['172.32.0.1', false],
  ['1.2.3.4', false],
  ['', false]
]) {
  test(`trusted local IP detection: ${ip || 'empty'}`, () => {
    assert.equal(isTrustedLocalIp(ip), trusted);
  });
}

for (const [ip, expected] of [
  ['10.0.0.1', true],
  ['172.20.10.5', true],
  ['192.168.1.1', true],
  ['127.0.0.1', true],
  ['8.8.8.8', false],
  ['172.15.0.1', false],
  ['172.32.0.1', false],
  ['not-an-ip', false]
]) {
  test(`private IPv4 detection: ${ip}`, () => {
    assert.equal(isPrivateIpv4(ip), expected);
  });
}

for (const [host, allowed] of [
  ['localhost', true],
  ['127.0.0.1', true],
  ['0.0.0.0', true],
  ['192.168.1.15', true],
  ['10.0.2.15', true],
  ['172.20.0.4', true],
  ['8.8.8.8', false],
  ['example.com', false]
]) {
  test(`allowed network host: ${host}`, () => {
    assert.equal(isAllowedNetworkHost(host), allowed);
  });
}

for (const [password, placeholder] of [
  ['changeme', true],
  ['CHANGE_ME', false],
  ['password', true],
  ['admin', false],
  ['AdminFinal150!', false],
  ['User12345!', false],
  ['', true]
]) {
  test(`placeholder password detection: ${password || 'empty'}`, () => {
    assert.equal(isPlaceholderPassword(password), placeholder);
  });
}

for (const [from, to, min, max] of [
  [{ lat: 36.8, lng: 10.18 }, { lat: 36.8, lng: 10.18 }, 0, 0.01],
  [{ lat: 0, lng: 0 }, { lat: 0, lng: 0.001 }, 100, 120],
  [{ lat: 0, lng: 0 }, { lat: 0.001, lng: 0 }, 100, 120],
  [{ lat: 36.8, lng: 10.18 }, { lat: 36.801, lng: 10.181 }, 130, 150],
  [{ lat: -10, lng: -20 }, { lat: -10.01, lng: -20.01 }, 1500, 1600]
]) {
  test(`haversine distance is within expected range ${JSON.stringify(from)} to ${JSON.stringify(to)}`, () => {
    const distance = haversineMeters(from, to);
    assert.ok(distance >= min && distance <= max, `distance=${distance}`);
  });
}

for (const [a, b, expected] of [
  ['2026-01-01T00:00:00Z', '2026-01-01T00:00:10Z', 10],
  ['2026-01-01T00:00:10Z', '2026-01-01T00:00:00Z', 0],
  ['bad', '2026-01-01T00:00:00Z', null],
  ['2026-01-01T00:00:00Z', 'bad', null],
  [null, '2026-01-01T00:00:00Z', null]
]) {
  test(`diffSeconds case ${String(a)} -> ${String(b)}`, () => {
    assert.equal(diffSeconds(a, b), expected);
  });
}

for (const [name, prev, point, expectedReason] of [
  ['first point accepted', null, { lat: 36.8, lng: 10.18, accuracy: 20, capturedAt: '2026-01-01T00:00:00Z' }, 'first-point'],
  ['bad latitude currently sanitized by API layer, pure analyzer accepts finite point', null, { lat: 100, lng: 10.18, accuracy: 20 }, 'first-point'],
  ['bad longitude currently sanitized by API layer, pure analyzer accepts finite point', null, { lat: 36.8, lng: 200, accuracy: 20 }, 'first-point'],
  ['bad accuracy rejected', null, { lat: 36.8, lng: 10.18, accuracy: 9999 }, 'low-accuracy'],
  ['duplicate rejected', { lat: 36.8, lng: 10.18, capturedAt: '2026-01-01T00:00:00Z' }, { lat: 36.8, lng: 10.18, accuracy: 20, capturedAt: '2026-01-01T00:00:01Z' }, 'duplicate'],
  ['large jump starts new segment', { lat: 36.8, lng: 10.18, capturedAt: '2026-01-01T00:00:00Z' }, { lat: 37.8, lng: 10.18, accuracy: 20, capturedAt: '2026-01-01T01:00:00Z' }, 'jump-cut'],
  ['normal point accepted', { lat: 36.8, lng: 10.18, capturedAt: '2026-01-01T00:00:00Z' }, { lat: 36.801, lng: 10.181, accuracy: 20, capturedAt: '2026-01-01T00:01:00Z' }, 'ok']
]) {
  test(`track analysis: ${name}`, () => {
    const decision = analyzeTrackPoint(prev, point);
    assert.equal(decision.reason, expectedReason);
  });
}

for (let count = 1; count <= 8; count += 1) {
  test(`buildRouteSegments keeps ordered accepted points for count ${count}`, () => {
    const points = Array.from({ length: count }, (_, index) => ({
      lat: 36.8 + index * 0.0002,
      lng: 10.18 + index * 0.0002,
      accuracy: 15,
      capturedAt: new Date(Date.UTC(2026, 0, 1, 0, index, 0)).toISOString()
    })).reverse();
    const segments = buildRouteSegments(points);
    const total = segments.reduce((sum, segment) => sum + segment.length, 0);
    assert.equal(total, count);
    assert.equal(segments[0][0].lat, 36.8);
  });
}

const apiCases = [
  ['health endpoint returns ok', async (baseUrl) => {
    const result = await get(baseUrl, '/api/health');
    assert.equal(result.response.status, 200);
    assert.equal(result.body.ok, true);
  }],
  ['bootstrap endpoint returns default admin username', async (baseUrl) => {
    const result = await get(baseUrl, '/api/bootstrap');
    assert.equal(result.response.status, 200);
    assert.equal(result.body.defaultAdminUsername, 'admin');
  }],
  ['admin login succeeds', async (baseUrl) => {
    const result = await login(baseUrl, 'admin', 'AdminFinal150!');
    assert.equal(result.response.status, 200);
    assert.equal(result.body.profile.isAdmin, true);
  }],
  ['user login succeeds', async (baseUrl) => {
    const result = await login(baseUrl, 'user', 'User12345!');
    assert.equal(result.response.status, 200);
    assert.equal(result.body.profile.isAdmin, false);
  }],
  ['wrong login fails', async (baseUrl) => {
    const result = await login(baseUrl, 'user', 'wrong-password');
    assert.equal(result.response.status, 401);
  }],
  ['missing token blocks /api/me', async (baseUrl) => {
    const result = await get(baseUrl, '/api/me');
    assert.equal(result.response.status, 401);
  }],
  ['admin overview requires admin', async (baseUrl) => {
    const user = await login(baseUrl, 'user', 'User12345!');
    const result = await get(baseUrl, '/api/admin/overview', user.body.token);
    assert.equal(result.response.status, 403);
  }],
  ['admin overview works for admin', async (baseUrl) => {
    const admin = await login(baseUrl, 'admin', 'AdminFinal150!');
    const result = await get(baseUrl, '/api/admin/overview', admin.body.token);
    assert.equal(result.response.status, 200);
    assert.ok(result.body.users.length >= 2);
  }],
  ['agent create then login works', async (baseUrl) => {
    const admin = await login(baseUrl, 'admin', 'AdminFinal150!');
    const created = await post(baseUrl, '/api/admin/users', admin.body.token, { fullName: 'Agent Final', username: 'agent.final', password: 'AgentFinal1!', role: 'Terrain', deviceLabel: 'Mobile' });
    assert.equal(created.response.status, 200);
    const agent = await login(baseUrl, 'agent.final', 'AgentFinal1!');
    assert.equal(agent.response.status, 200);
  }],
  ['duplicate agent creation fails', async (baseUrl) => {
    const admin = await login(baseUrl, 'admin', 'AdminFinal150!');
    await post(baseUrl, '/api/admin/users', admin.body.token, { fullName: 'Dup', username: 'dup.user', password: 'DupUser1!', role: 'Terrain', deviceLabel: 'Mobile' });
    const duplicate = await post(baseUrl, '/api/admin/users', admin.body.token, { fullName: 'Dup', username: 'dup.user', password: 'DupUser1!', role: 'Terrain', deviceLabel: 'Mobile' });
    assert.equal(duplicate.response.status, 400);
  }],
  ['empty direct message rejected', async (baseUrl) => {
    const admin = await login(baseUrl, 'admin', 'AdminFinal150!');
    const user = await login(baseUrl, 'user', 'User12345!');
    const result = await post(baseUrl, '/api/messages/direct', user.body.token, { toUserId: admin.body.profile.id, body: '' });
    assert.equal(result.response.status, 400);
  }],
  ['direct message user to admin saved', async (baseUrl) => {
    const admin = await login(baseUrl, 'admin', 'AdminFinal150!');
    const user = await login(baseUrl, 'user', 'User12345!');
    const result = await post(baseUrl, '/api/messages/direct', user.body.token, { toUserId: admin.body.profile.id, body: 'salam admin' });
    assert.equal(result.response.status, 200);
    const thread = await get(baseUrl, `/api/messages/thread/direct:${user.body.profile.id}`, admin.body.token);
    assert.equal(thread.response.status, 200);
    assert.equal(thread.body.messages.some((message) => message.body === 'salam admin'), true);
  }],
  ['direct message admin to user saved', async (baseUrl) => {
    const admin = await login(baseUrl, 'admin', 'AdminFinal150!');
    const user = await login(baseUrl, 'user', 'User12345!');
    const result = await post(baseUrl, '/api/messages/direct', admin.body.token, { toUserId: user.body.profile.id, body: 'recu user' });
    assert.equal(result.response.status, 200);
    const thread = await get(baseUrl, `/api/messages/thread/direct:${admin.body.profile.id}`, user.body.token);
    assert.equal(thread.body.messages.some((message) => message.body === 'recu user'), true);
  }],
  ['group broadcast admin only works', async (baseUrl) => {
    const admin = await login(baseUrl, 'admin', 'AdminFinal150!');
    const result = await post(baseUrl, '/api/messages/group', admin.body.token, { body: 'message global', channel: 'all-agents' });
    assert.equal(result.response.status, 200);
    assert.equal(result.body.message.kind, 'broadcast');
  }],
  ['user group broadcast is blocked', async (baseUrl) => {
    const user = await login(baseUrl, 'user', 'User12345!');
    const result = await post(baseUrl, '/api/messages/group', user.body.token, { body: 'not allowed', channel: 'all-agents' });
    assert.equal(result.response.status, 403);
  }],
  ['critical alert can be sent by user', async (baseUrl) => {
    const user = await login(baseUrl, 'user', 'User12345!');
    const result = await post(baseUrl, '/api/messages/critical-alert', user.body.token, { body: 'alerte terrain' });
    assert.equal(result.response.status, 200);
    assert.equal(result.body.message.severity, 'critical');
  }],
  ['admin can reset user password', async (baseUrl) => {
    const admin = await login(baseUrl, 'admin', 'AdminFinal150!');
    const me = await get(baseUrl, '/api/admin/overview', admin.body.token);
    const user = me.body.users.find((entry) => entry.username === 'user');
    const reset = await patch(baseUrl, `/api/admin/users/${user.id}`, admin.body.token, { password: 'UserReset150!' });
    assert.equal(reset.response.status, 200);
    const relogin = await login(baseUrl, 'user', 'UserReset150!');
    assert.equal(relogin.response.status, 200);
  }],
  ['admin cannot deactivate self', async (baseUrl) => {
    const admin = await login(baseUrl, 'admin', 'AdminFinal150!');
    const result = await patch(baseUrl, `/api/admin/users/${admin.body.profile.id}`, admin.body.token, { active: false });
    assert.equal(result.response.status, 400);
  }],
  ['deactivated user cannot reuse token', async (baseUrl) => {
    const admin = await login(baseUrl, 'admin', 'AdminFinal150!');
    const user = await login(baseUrl, 'user', 'User12345!');
    await patch(baseUrl, `/api/admin/users/${user.body.profile.id}`, admin.body.token, { active: false });
    const result = await get(baseUrl, '/api/me', user.body.token);
    assert.equal(result.response.status, 401);
  }],
  ['export users hides password hashes', async (baseUrl) => {
    const admin = await login(baseUrl, 'admin', 'AdminFinal150!');
    const result = await get(baseUrl, '/api/admin/export/users', admin.body.token);
    assert.equal(result.response.status, 200);
    assert.equal(result.text.includes('passwordHash'), false);
  }],
  ['user export users blocked', async (baseUrl) => {
    const user = await login(baseUrl, 'user', 'User12345!');
    const result = await get(baseUrl, '/api/admin/export/users', user.body.token);
    assert.equal(result.response.status, 403);
  }],
  ['history csv export has csv content', async (baseUrl) => {
    const admin = await login(baseUrl, 'admin', 'AdminFinal150!');
    const response = await fetch(`${baseUrl}/api/admin/export/history.csv`, { headers: { Authorization: `Bearer ${admin.body.token}` } });
    const text = await response.text();
    assert.equal(response.status, 200);
    assert.equal(text.startsWith('id,userId,'), true);
  }]
];

for (const [name, fn] of apiCases) {
  test(`api final regression: ${name}`, async (t) => {
    const { baseUrl } = await startApp(t);
    await fn(baseUrl);
  });
}
