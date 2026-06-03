const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDigitalImpactApp } = require('../src/app');

const projectRoot = path.resolve(__dirname, '..');

async function startApp(t) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'digitalimpact-alert-routing-'));
  const instance = await createDigitalImpactApp({
    rootDir: projectRoot,
    envOverrides: {
      HOST: '127.0.0.1', PORT: '0', DB_DRIVER: 'json', DB_FILE: path.join(tempDir, 'db.json'), DATA_DIR: tempDir,
      ADMIN_PASSWORD: 'AdminAlert150!', DEFAULT_AGENT_USERNAME: 'user', DEFAULT_AGENT_PASSWORD: 'User12345!',
      FORCE_BOOTSTRAP_ADMIN_SYNC: 'true', FORCE_BOOTSTRAP_AGENT_SYNC: 'true'
    }
  });
  await new Promise((resolve) => instance.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${instance.server.address().port}`;
  t.after(async () => { await instance.close(); fs.rmSync(tempDir, { recursive: true, force: true }); });
  return baseUrl;
}

async function json(promise) {
  const response = await promise;
  const text = await response.text();
  return { response, body: text ? JSON.parse(text) : null };
}
async function login(baseUrl, username, password) {
  return json(fetch(`${baseUrl}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) }));
}
async function post(baseUrl, pathName, token, body) {
  return json(fetch(`${baseUrl}${pathName}`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
}
async function get(baseUrl, pathName, token) {
  return json(fetch(`${baseUrl}${pathName}`, { headers: { Authorization: `Bearer ${token}` } }));
}

test('critical alert routing: admin alert is delivered to every agent through all-agents', async (t) => {
  const baseUrl = await startApp(t);
  const admin = await login(baseUrl, 'admin', 'AdminAlert150!');
  const user = await login(baseUrl, 'user', 'User12345!');
  const sent = await post(baseUrl, '/api/messages/critical-alert', admin.body.token, { body: 'Ordre critique superviseur' });
  assert.equal(sent.response.status, 200);
  assert.equal(sent.body.message.recipientType, 'all-agents');
  assert.equal(sent.body.message.severity, 'critical');
  const userThread = await get(baseUrl, '/api/messages/thread/all-agents', user.body.token);
  assert.equal(userThread.response.status, 200);
  assert.ok(userThread.body.messages.some((m) => m.body === 'Ordre critique superviseur' && m.severity === 'critical'));
});

test('critical alert routing: agent alert is delivered to supervisors through all-admins', async (t) => {
  const baseUrl = await startApp(t);
  const admin = await login(baseUrl, 'admin', 'AdminAlert150!');
  const user = await login(baseUrl, 'user', 'User12345!');
  const sent = await post(baseUrl, '/api/messages/critical-alert', user.body.token, { body: 'Alerte terrain agent' });
  assert.equal(sent.response.status, 200);
  assert.equal(sent.body.message.recipientType, 'all-admins');
  assert.equal(sent.body.message.severity, 'critical');
  const adminThread = await get(baseUrl, '/api/messages/thread/all-admins', admin.body.token);
  assert.equal(adminThread.response.status, 200);
  assert.ok(adminThread.body.messages.some((m) => m.body === 'Alerte terrain agent' && m.severity === 'critical'));
});

test('critical alert routing: admin critical broadcast remains visible to agents', async (t) => {
  const baseUrl = await startApp(t);
  const admin = await login(baseUrl, 'admin', 'AdminAlert150!');
  const user = await login(baseUrl, 'user', 'User12345!');
  const sent = await post(baseUrl, '/api/messages/group', admin.body.token, { channel: 'all-agents', body: 'Diffusion rouge generale', severity: 'critical' });
  assert.equal(sent.response.status, 200);
  assert.equal(sent.body.message.recipientType, 'all-agents');
  const userThread = await get(baseUrl, '/api/messages/thread/all-agents', user.body.token);
  assert.ok(userThread.body.messages.some((m) => m.body === 'Diffusion rouge generale' && m.kind === 'broadcast' && m.severity === 'critical'));
});

test('critical alert routing: direct critical message keeps critical severity in the user conversation', async (t) => {
  const baseUrl = await startApp(t);
  const admin = await login(baseUrl, 'admin', 'AdminAlert150!');
  const user = await login(baseUrl, 'user', 'User12345!');
  const sent = await post(baseUrl, '/api/messages/direct', admin.body.token, { toUserId: user.body.profile.id, body: 'Message rouge direct', severity: 'critical' });
  assert.equal(sent.response.status, 200);
  assert.equal(sent.body.message.severity, 'critical');
  const direct = await get(baseUrl, `/api/messages/thread/direct:${admin.body.profile.id}`, user.body.token);
  assert.ok(direct.body.messages.some((m) => m.body === 'Message rouge direct' && m.severity === 'critical'));
});
