const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDigitalImpactApp } = require('../src/app');

const projectRoot = path.resolve(__dirname, '..');

async function startApp(t, envOverrides = {}) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'digitalimpact-deep-'));
  const instance = await createDigitalImpactApp({
    rootDir: projectRoot,
    envOverrides: {
      HOST: '127.0.0.1',
      PORT: '0',
      DB_FILE: path.join(tempDir, 'db.json'),
      DATA_DIR: tempDir,
      DB_DRIVER: 'json',
      ALLOW_LAN_ORIGINS: 'false',
      ADMIN_USERNAME: 'admin',
      ADMIN_PASSWORD: 'DigitalImpactAdmin!2026',
      FORCE_BOOTSTRAP_ADMIN_SYNC: 'true',
      DEFAULT_AGENT_USERNAME: 'user',
      DEFAULT_AGENT_PASSWORD: 'User12345!',
      FORCE_BOOTSTRAP_AGENT_SYNC: 'true',
      ...envOverrides
    }
  });
  await new Promise((resolve) => instance.server.listen(0, '127.0.0.1', resolve));
  const { port } = instance.server.address();
  t.after(async () => {
    await instance.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });
  return { instance, baseUrl: `http://127.0.0.1:${port}`, tempDir };
}

async function json(requestPromise) {
  const response = await requestPromise;
  const contentType = response.headers.get('content-type') || '';
  const body = contentType.includes('application/json') ? await response.json() : await response.text();
  return { response, body };
}

async function login(baseUrl, username, password) {
  const out = await json(fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  }));
  assert.equal(out.response.status, 200, `login failed: ${username} ${JSON.stringify(out.body)}`);
  return out.body;
}

function headers(token) {
  return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
}

test('deep auth matrix: invalid credentials, logout, and stale tokens are rejected cleanly', async (t) => {
  const { baseUrl } = await startApp(t);

  const bad = await json(fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'user', password: 'wrong-password' })
  }));
  assert.equal(bad.response.status, 401);

  const user = await login(baseUrl, 'user', 'User12345!');
  const ok = await json(fetch(`${baseUrl}/api/me`, { headers: headers(user.token) }));
  assert.equal(ok.response.status, 200);
  assert.equal(ok.body.profile.username, 'user');

  const logout = await json(fetch(`${baseUrl}/api/auth/logout`, { method: 'POST', headers: headers(user.token) }));
  assert.equal(logout.response.status, 200);

  const afterLogout = await json(fetch(`${baseUrl}/api/me`, { headers: headers(user.token) }));
  assert.equal(afterLogout.response.status, 401);
});

test('deep account matrix: duplicate users, weak passwords, and self-disable are blocked', async (t) => {
  const { baseUrl } = await startApp(t);
  const admin = await login(baseUrl, 'admin', 'DigitalImpactAdmin!2026');

  const duplicate = await json(fetch(`${baseUrl}/api/admin/users`, {
    method: 'POST',
    headers: headers(admin.token),
    body: JSON.stringify({ fullName: 'Dup', username: 'user', password: 'Another123!', role: 'Agent', deviceLabel: 'Mobile' })
  }));
  assert.equal(duplicate.response.status, 400);

  const weak = await json(fetch(`${baseUrl}/api/admin/users`, {
    method: 'POST',
    headers: headers(admin.token),
    body: JSON.stringify({ fullName: 'Weak', username: 'weak.user', password: '123', role: 'Agent', deviceLabel: 'Mobile' })
  }));
  assert.equal(weak.response.status, 400);

  const selfDisable = await json(fetch(`${baseUrl}/api/admin/users/${admin.profile.id}`, {
    method: 'PATCH',
    headers: headers(admin.token),
    body: JSON.stringify({ active: false })
  }));
  assert.equal(selfDisable.response.status, 400);
});

test('deep messaging matrix: unread count, read receipts, empty messages, and admin-only broadcast', async (t) => {
  const { baseUrl } = await startApp(t);
  const admin = await login(baseUrl, 'admin', 'DigitalImpactAdmin!2026');
  const user = await login(baseUrl, 'user', 'User12345!');

  const empty = await json(fetch(`${baseUrl}/api/messages/direct`, {
    method: 'POST',
    headers: headers(user.token),
    body: JSON.stringify({ toUserId: admin.profile.id, body: '   ' })
  }));
  assert.equal(empty.response.status, 400);

  const blockedBroadcast = await json(fetch(`${baseUrl}/api/messages/group`, {
    method: 'POST',
    headers: headers(user.token),
    body: JSON.stringify({ channel: 'all-agents', body: 'not allowed' })
  }));
  assert.equal(blockedBroadcast.response.status, 403);

  const sent = await json(fetch(`${baseUrl}/api/messages/direct`, {
    method: 'POST',
    headers: headers(user.token),
    body: JSON.stringify({ toUserId: admin.profile.id, body: 'ping admin deep' })
  }));
  assert.equal(sent.response.status, 200);

  const threadsBeforeRead = await json(fetch(`${baseUrl}/api/messages/threads`, { headers: headers(admin.token) }));
  const directThread = threadsBeforeRead.body.threads.find((thread) => thread.key === `direct:${user.profile.id}`);
  assert.equal(directThread.unread, 1);

  const read = await json(fetch(`${baseUrl}/api/messages/thread/direct:${user.profile.id}`, { headers: headers(admin.token) }));
  assert.equal(read.response.status, 200);
  assert.ok(read.body.messages.some((message) => message.body === 'ping admin deep' && message.mine === false));

  const threadsAfterRead = await json(fetch(`${baseUrl}/api/messages/threads`, { headers: headers(admin.token) }));
  const afterThread = threadsAfterRead.body.threads.find((thread) => thread.key === `direct:${user.profile.id}`);
  assert.equal(afterThread.unread, 0);
});

test('deep privacy matrix: agents never receive other agents live coordinates', async (t) => {
  const { instance, baseUrl } = await startApp(t);
  const admin = await login(baseUrl, 'admin', 'DigitalImpactAdmin!2026');
  const user = await login(baseUrl, 'user', 'User12345!');

  const created = await json(fetch(`${baseUrl}/api/admin/users`, {
    method: 'POST',
    headers: headers(admin.token),
    body: JSON.stringify({ fullName: 'Agent Secret', username: 'agent.secret', password: 'Secret123!', role: 'Agent', deviceLabel: 'Mobile' })
  }));
  assert.equal(created.response.status, 200);
  const secret = instance.store.db.users.find((entry) => entry.username === 'agent.secret');
  secret.live = { lat: 36.8, lng: 10.2, accuracy: 5, speed: 1, heading: 0, battery: 90, source: 'gps', updatedAt: new Date().toISOString() };
  instance.store.writeDbNow();

  const agentView = await json(fetch(`${baseUrl}/api/me`, { headers: headers(user.token) }));
  assert.equal(agentView.response.status, 200);
  const visibleSecret = agentView.body.users.find((entry) => entry.username === 'agent.secret');
  assert.equal(visibleSecret.live.lat, null);
  assert.equal(visibleSecret.live.lng, null);

  const adminView = await json(fetch(`${baseUrl}/api/me`, { headers: headers(admin.token) }));
  const adminSecret = adminView.body.users.find((entry) => entry.username === 'agent.secret');
  assert.equal(adminSecret.live.lat, 36.8);
  assert.equal(adminSecret.live.lng, 10.2);
});

test('deep export matrix: exports are admin-only and never expose password hashes', async (t) => {
  const { baseUrl } = await startApp(t);
  const admin = await login(baseUrl, 'admin', 'DigitalImpactAdmin!2026');
  const user = await login(baseUrl, 'user', 'User12345!');

  const userExport = await fetch(`${baseUrl}/api/admin/export/users`, { headers: headers(user.token) });
  assert.equal(userExport.status, 403);

  const adminExport = await fetch(`${baseUrl}/api/admin/export/users`, { headers: headers(admin.token) });
  assert.equal(adminExport.status, 200);
  const text = await adminExport.text();
  assert.doesNotMatch(text, /passwordHash|DigitalImpactAdmin|User12345/i);
  const parsed = JSON.parse(text);
  assert.ok(parsed.some((entry) => entry.username === 'admin'));
  assert.ok(parsed.some((entry) => entry.username === 'user'));
});
