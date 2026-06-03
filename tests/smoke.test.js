const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDigitalImpactApp } = require('../src/app');
const { hashPassword } = require('../src/security');

const projectRoot = path.resolve(__dirname, '..');

async function startApp(t, envOverrides, options = {}) {
  const tempDir = options.tempDir || fs.mkdtempSync(path.join(os.tmpdir(), 'digitalimpact-test-'));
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
      ...envOverrides
    }
  });

  await new Promise((resolve) => instance.server.listen(0, '127.0.0.1', resolve));
  const { port } = instance.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  if (!options.manualCleanup) {
    t.after(async () => {
      await instance.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    });
  }

  return { instance, baseUrl, tempDir, dbFile };
}

async function json(requestPromise) {
  const response = await requestPromise;
  const body = await response.json();
  return { response, body };
}

test('configured admin can log in, change password, and access admin routes', async (t) => {
  const { baseUrl } = await startApp(t, {
    ADMIN_PASSWORD: 'AdminV43!Strong'
  });

  const login = await json(fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'AdminV43!Strong' })
  }));

  assert.equal(login.response.status, 200);
  assert.equal(login.body.profile.mustChangePassword, false);
  const token = login.body.token;

  const me = await json(fetch(`${baseUrl}/api/me`, {
    headers: { Authorization: `Bearer ${token}` }
  }));
  assert.equal(me.response.status, 200);
  assert.equal(me.body.security.mustChangePassword, false);

  const createAgent = await json(fetch(`${baseUrl}/api/admin/users`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      fullName: 'Agent One',
      username: 'agent.one',
      password: 'AgentPass1!',
      role: 'Terrain',
      deviceLabel: 'Mobile'
    })
  }));
  assert.equal(createAgent.response.status, 200);
  assert.equal(createAgent.body.user.username, 'agent.one');

  const changePassword = await json(fetch(`${baseUrl}/api/auth/change-password`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      currentPassword: 'AdminV43!Strong',
      newPassword: 'AdminV43!Stronger'
    })
  }));
  assert.equal(changePassword.response.status, 200);

  const relogin = await json(fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'AdminV43!Stronger' })
  }));
  assert.equal(relogin.response.status, 200);
});

test('generated bootstrap password forces change on first use', async (t) => {
  const { instance, baseUrl } = await startApp(t, {
    ADMIN_PASSWORD: ''
  });

  assert.ok(instance.startup.generatedAdminPassword);

  const login = await json(fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: instance.startup.generatedAdminPassword })
  }));
  assert.equal(login.response.status, 200);
  assert.equal(login.body.profile.mustChangePassword, true);
  const token = login.body.token;

  const me = await json(fetch(`${baseUrl}/api/me`, {
    headers: { Authorization: `Bearer ${token}` }
  }));
  assert.equal(me.body.security.mustChangePassword, true);

  const changePassword = await json(fetch(`${baseUrl}/api/auth/change-password`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      currentPassword: instance.startup.generatedAdminPassword,
      newPassword: 'AdminV43!Fresh'
    })
  }));
  assert.equal(changePassword.response.status, 200);
  assert.equal(changePassword.body.profile.mustChangePassword, false);

  const oldPasswordRetry = await json(fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: instance.startup.generatedAdminPassword })
  }));
  assert.equal(oldPasswordRetry.response.status, 401);

  const relogin = await json(fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'AdminV43!Fresh' })
  }));
  assert.equal(relogin.response.status, 200);
});

test('force bootstrap admin sync updates stored admin hash to launcher password', async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'digitalimpact-test-sync-'));
  const first = await startApp(t, { ADMIN_PASSWORD: 'FirstAdmin!123' }, { tempDir, manualCleanup: true });
  const admin = first.instance.store.db.users.find((entry) => entry.username === 'admin');
  admin.passwordHash = hashPassword('OldAdmin!123');
  first.instance.store.writeDbNow();
  await first.instance.close();

  const restarted = await startApp(t, {
    ADMIN_PASSWORD: 'ResyncedAdmin!123',
    FORCE_BOOTSTRAP_ADMIN_SYNC: 'true'
  }, { tempDir, manualCleanup: true });

  const login = await json(fetch(`${restarted.baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'ResyncedAdmin!123' })
  }));
  assert.equal(login.response.status, 200);

  t.after(async () => {
    await restarted.instance.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });
});

test('route endpoints return user history segments for self and admin selection', async (t) => {
  const { instance, baseUrl } = await startApp(t, { ADMIN_PASSWORD: 'AdminV43!Strong' });

  const adminLogin = await json(fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'AdminV43!Strong' })
  }));
  const adminToken = adminLogin.body.token;

  const createAgent = await json(fetch(`${baseUrl}/api/admin/users`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: 'Agent Route',
      username: 'agent.route',
      password: 'AgentRoute1!',
      role: 'Terrain',
      deviceLabel: 'Mobile'
    })
  }));
  const agentId = createAgent.body.user.id;

  instance.store.db.history.push(
    { id: 'p1', userId: agentId, username: 'agent.route', fullName: 'Agent Route', lat: 36.8, lng: 10.18, source: 'gps', status: 'active', capturedAt: '2026-03-22T15:00:00.000Z' },
    { id: 'p2', userId: agentId, username: 'agent.route', fullName: 'Agent Route', lat: 36.801, lng: 10.181, source: 'gps', status: 'active', capturedAt: '2026-03-22T15:00:20.000Z' }
  );
  instance.store.writeDbNow();

  const adminRoute = await json(fetch(`${baseUrl}/api/admin/route/${agentId}`, {
    headers: { Authorization: `Bearer ${adminToken}` }
  }));
  assert.equal(adminRoute.response.status, 200);
  assert.equal(adminRoute.body.user.id, agentId);
  assert.equal(adminRoute.body.route.segments.length, 1);

  const agentLogin = await json(fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'agent.route', password: 'AgentRoute1!' })
  }));
  const agentToken = agentLogin.body.token;
  const selfRoute = await json(fetch(`${baseUrl}/api/me/route`, {
    headers: { Authorization: `Bearer ${agentToken}` }
  }));
  assert.equal(selfRoute.response.status, 200);
  assert.equal(selfRoute.body.route.segments.length, 1);
});

test('foreign origins are rejected on API routes', async (t) => {
  const { baseUrl } = await startApp(t, {
    ADMIN_PASSWORD: 'AdminV43!Strong'
  });

  const response = await fetch(`${baseUrl}/api/bootstrap`, {
    headers: {
      Origin: 'http://evil.example.com'
    }
  });
  assert.equal(response.status, 403);
  const body = await response.json();
  assert.equal(body.ok, false);
});

test('configured public origin is accepted when ALLOWED_ORIGINS is set', async (t) => {
  const { baseUrl } = await startApp(t, {
    ADMIN_PASSWORD: 'AdminV43!Strong',
    ALLOWED_ORIGINS: 'https://digitalimpact.example.com',
    ALLOW_LAN_ORIGINS: 'false'
  });

  const response = await fetch(`${baseUrl}/api/bootstrap`, {
    headers: {
      Origin: 'https://digitalimpact.example.com'
    }
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
});

test('bootstrap default agent user can log in alongside admin', async (t) => {
  const { baseUrl } = await startApp(t, {
    ADMIN_PASSWORD: 'AdminV45!Strong',
    FORCE_BOOTSTRAP_ADMIN_SYNC: 'true',
    DEFAULT_AGENT_USERNAME: 'user',
    DEFAULT_AGENT_PASSWORD: 'User12345!',
    FORCE_BOOTSTRAP_AGENT_SYNC: 'true'
  });

  const adminLogin = await json(fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'AdminV45!Strong' })
  }));
  assert.equal(adminLogin.response.status, 200);
  assert.equal(adminLogin.body.profile.isAdmin, true);

  const userLogin = await json(fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'user', password: 'User12345!' })
  }));
  assert.equal(userLogin.response.status, 200);
  assert.equal(userLogin.body.profile.isAdmin, false);
  assert.equal(userLogin.body.profile.username, 'user');

  const me = await json(fetch(`${baseUrl}/api/me`, {
    headers: { Authorization: `Bearer ${userLogin.body.token}` }
  }));
  assert.equal(me.response.status, 200);
  assert.equal(me.body.profile.username, 'user');
});

test('messaging works between default user and admin in both directions', async (t) => {
  const { baseUrl } = await startApp(t, {
    ADMIN_PASSWORD: 'AdminMsg!123',
    FORCE_BOOTSTRAP_ADMIN_SYNC: 'true',
    DEFAULT_AGENT_USERNAME: 'user',
    DEFAULT_AGENT_PASSWORD: 'User12345!',
    FORCE_BOOTSTRAP_AGENT_SYNC: 'true'
  });

  const adminLogin = await json(fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'AdminMsg!123' })
  }));
  const userLogin = await json(fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'user', password: 'User12345!' })
  }));
  assert.equal(adminLogin.response.status, 200);
  assert.equal(userLogin.response.status, 200);

  const adminToken = adminLogin.body.token;
  const userToken = userLogin.body.token;
  const adminId = adminLogin.body.profile.id;
  const userId = userLogin.body.profile.id;

  const userThreadsBefore = await json(fetch(`${baseUrl}/api/messages/threads`, {
    headers: { Authorization: `Bearer ${userToken}` }
  }));
  assert.equal(userThreadsBefore.response.status, 200);
  assert.ok(userThreadsBefore.body.threads.some((thread) => thread.key === `direct:${adminId}`));

  const adminThreadsBefore = await json(fetch(`${baseUrl}/api/messages/threads`, {
    headers: { Authorization: `Bearer ${adminToken}` }
  }));
  assert.equal(adminThreadsBefore.response.status, 200);
  assert.ok(adminThreadsBefore.body.threads.some((thread) => thread.key === `direct:${userId}`));

  const fromUser = await json(fetch(`${baseUrl}/api/messages/direct`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ toUserId: adminId, body: 'cc admin realtime' })
  }));
  assert.equal(fromUser.response.status, 200);
  assert.equal(fromUser.body.message.fromFullName, 'Utilisateur agent');

  const adminThread = await json(fetch(`${baseUrl}/api/messages/thread/direct:${userId}`, {
    headers: { Authorization: `Bearer ${adminToken}` }
  }));
  assert.equal(adminThread.response.status, 200);
  assert.equal(adminThread.body.messages.at(-1).body, 'cc admin realtime');
  assert.equal(adminThread.body.messages.at(-1).fromFullName, 'Utilisateur agent');

  const fromAdmin = await json(fetch(`${baseUrl}/api/messages/direct`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ toUserId: userId, body: 'cc user realtime' })
  }));
  assert.equal(fromAdmin.response.status, 200);
  assert.equal(fromAdmin.body.message.fromFullName, 'Administrateur principal');

  const userThread = await json(fetch(`${baseUrl}/api/messages/thread/direct:${adminId}`, {
    headers: { Authorization: `Bearer ${userToken}` }
  }));
  assert.equal(userThread.response.status, 200);
  assert.equal(userThread.body.messages.at(-1).body, 'cc user realtime');
  assert.equal(userThread.body.messages.at(-1).fromFullName, 'Administrateur principal');

  const broadcast = await json(fetch(`${baseUrl}/api/messages/group`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ channel: 'all-agents', body: 'diffusion ok' })
  }));
  assert.equal(broadcast.response.status, 200);

  const groupThread = await json(fetch(`${baseUrl}/api/messages/thread/all-agents`, {
    headers: { Authorization: `Bearer ${userToken}` }
  }));
  assert.equal(groupThread.response.status, 200);
  assert.equal(groupThread.body.messages.at(-1).body, 'diffusion ok');
});

test('admin can reset an agent password and the agent can immediately log in', async (t) => {
  const { baseUrl } = await startApp(t, {
    ADMIN_PASSWORD: 'AdminReset!123',
    FORCE_BOOTSTRAP_ADMIN_SYNC: 'true',
    DEFAULT_AGENT_USERNAME: 'user',
    DEFAULT_AGENT_PASSWORD: 'OldUser123!',
    FORCE_BOOTSTRAP_AGENT_SYNC: 'true'
  });

  const adminLogin = await json(fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'AdminReset!123' })
  }));
  assert.equal(adminLogin.response.status, 200);

  const meBefore = await json(fetch(`${baseUrl}/api/me`, {
    headers: { Authorization: `Bearer ${adminLogin.body.token}` }
  }));
  const user = meBefore.body.users.find((entry) => entry.username === 'user');
  assert.ok(user);

  const reset = await json(fetch(`${baseUrl}/api/admin/users/${user.id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminLogin.body.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'NewUser123!' })
  }));
  assert.equal(reset.response.status, 200);

  const oldLogin = await json(fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'user', password: 'OldUser123!' })
  }));
  assert.equal(oldLogin.response.status, 401);

  const newLogin = await json(fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'user', password: 'NewUser123!' })
  }));
  assert.equal(newLogin.response.status, 200);
  assert.equal(newLogin.body.profile.username, 'user');
});
