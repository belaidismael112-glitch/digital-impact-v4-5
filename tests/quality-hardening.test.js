const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDigitalImpactApp } = require('../src/app');

const projectRoot = path.resolve(__dirname, '..');

async function startApp(t, envOverrides = {}) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'digitalimpact-quality-'));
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
  const baseUrl = `http://127.0.0.1:${port}`;
  t.after(async () => {
    await instance.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });
  return { instance, baseUrl };
}

async function json(requestPromise) {
  const response = await requestPromise;
  const contentType = response.headers.get('content-type') || '';
  const body = contentType.includes('application/json') ? await response.json() : await response.text();
  return { response, body };
}

async function login(baseUrl, username, password) {
  const result = await json(fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  }));
  assert.equal(result.response.status, 200, `login failed for ${username}: ${JSON.stringify(result.body)}`);
  return result.body;
}

function auth(token) {
  return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
}

test('static frontend files and health endpoint are available', async (t) => {
  const { baseUrl } = await startApp(t);
  const health = await json(fetch(`${baseUrl}/api/health`));
  assert.equal(health.response.status, 200);
  assert.equal(health.body.ok, true);

  const html = await fetch(`${baseUrl}/`);
  assert.equal(html.status, 200);
  assert.match(await html.text(), /Digital Impact V4\.5/);

  const js = await fetch(`${baseUrl}/app.js`);
  assert.equal(js.status, 200);
  assert.match(await js.text(), /sendCurrentMessage/);
});

test('admin and default user work simultaneously with isolated permissions', async (t) => {
  const { baseUrl } = await startApp(t);
  const admin = await login(baseUrl, 'admin', 'DigitalImpactAdmin!2026');
  const user = await login(baseUrl, 'user', 'User12345!');

  assert.equal(admin.profile.isAdmin, true);
  assert.equal(user.profile.isAdmin, false);
  assert.notEqual(admin.token, user.token);

  const userAdminView = await json(fetch(`${baseUrl}/api/admin/overview`, { headers: auth(user.token) }));
  assert.equal(userAdminView.response.status, 403);

  const adminMe = await json(fetch(`${baseUrl}/api/me`, { headers: auth(admin.token) }));
  const userMe = await json(fetch(`${baseUrl}/api/me`, { headers: auth(user.token) }));
  assert.equal(adminMe.response.status, 200);
  assert.equal(userMe.response.status, 200);
  assert.ok(adminMe.body.threads.some((thread) => thread.key === `direct:${user.profile.id}`));
  assert.ok(userMe.body.threads.some((thread) => thread.key === `direct:${admin.profile.id}`));
});

test('created users can log in immediately and reset password from admin', async (t) => {
  const { baseUrl } = await startApp(t);
  const admin = await login(baseUrl, 'admin', 'DigitalImpactAdmin!2026');

  const created = await json(fetch(`${baseUrl}/api/admin/users`, {
    method: 'POST',
    headers: auth(admin.token),
    body: JSON.stringify({
      fullName: 'Agent Controle',
      username: 'agent.controle',
      password: 'Controle123!',
      role: 'Agent terrain',
      deviceLabel: 'Mobile'
    })
  }));
  assert.equal(created.response.status, 200);
  const firstLogin = await login(baseUrl, 'agent.controle', 'Controle123!');
  assert.equal(firstLogin.profile.username, 'agent.controle');

  const reset = await json(fetch(`${baseUrl}/api/admin/users/${created.body.user.id}`, {
    method: 'PATCH',
    headers: auth(admin.token),
    body: JSON.stringify({ password: 'Controle456!' })
  }));
  assert.equal(reset.response.status, 200);

  const oldPassword = await json(fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'agent.controle', password: 'Controle123!' })
  }));
  assert.equal(oldPassword.response.status, 401);
  await login(baseUrl, 'agent.controle', 'Controle456!');
});

test('direct messages and broadcasts are stored in the right threads', async (t) => {
  const { baseUrl } = await startApp(t);
  const admin = await login(baseUrl, 'admin', 'DigitalImpactAdmin!2026');
  const user = await login(baseUrl, 'user', 'User12345!');

  const userToAdmin = await json(fetch(`${baseUrl}/api/messages/direct`, {
    method: 'POST',
    headers: auth(user.token),
    body: JSON.stringify({ toUserId: admin.profile.id, body: 'message user vers admin' })
  }));
  assert.equal(userToAdmin.response.status, 200);

  const adminThread = await json(fetch(`${baseUrl}/api/messages/thread/direct:${user.profile.id}`, { headers: auth(admin.token) }));
  assert.equal(adminThread.response.status, 200);
  assert.ok(adminThread.body.messages.some((msg) => msg.body === 'message user vers admin' && msg.mine === false));

  const adminToUser = await json(fetch(`${baseUrl}/api/messages/direct`, {
    method: 'POST',
    headers: auth(admin.token),
    body: JSON.stringify({ toUserId: user.profile.id, body: 'message admin vers user' })
  }));
  assert.equal(adminToUser.response.status, 200);

  const userThread = await json(fetch(`${baseUrl}/api/messages/thread/direct:${admin.profile.id}`, { headers: auth(user.token) }));
  assert.equal(userThread.response.status, 200);
  assert.ok(userThread.body.messages.some((msg) => msg.body === 'message admin vers user' && msg.mine === false));

  const broadcast = await json(fetch(`${baseUrl}/api/messages/group`, {
    method: 'POST',
    headers: auth(admin.token),
    body: JSON.stringify({ channel: 'all-agents', body: 'diffusion test', severity: 'critical' })
  }));
  assert.equal(broadcast.response.status, 200);
  const allAgents = await json(fetch(`${baseUrl}/api/messages/thread/all-agents`, { headers: auth(user.token) }));
  assert.ok(allAgents.body.messages.some((msg) => msg.body === 'diffusion test' && msg.severity === 'critical'));
});

test('deactivated users cannot continue using old sessions', async (t) => {
  const { baseUrl } = await startApp(t);
  const admin = await login(baseUrl, 'admin', 'DigitalImpactAdmin!2026');
  const user = await login(baseUrl, 'user', 'User12345!');

  const disabled = await json(fetch(`${baseUrl}/api/admin/users/${user.profile.id}`, {
    method: 'PATCH',
    headers: auth(admin.token),
    body: JSON.stringify({ active: false })
  }));
  assert.equal(disabled.response.status, 200);

  const oldSession = await json(fetch(`${baseUrl}/api/me`, { headers: auth(user.token) }));
  assert.equal(oldSession.response.status, 401);

  const loginRetry = await json(fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'user', password: 'User12345!' })
  }));
  assert.equal(loginRetry.response.status, 401);
});
