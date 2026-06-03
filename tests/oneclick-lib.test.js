const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizePort, renderDockerEnv, buildAccessInfo } = require('../scripts/oneclick-lib');

test('normalizePort falls back on invalid values', () => {
  assert.equal(normalizePort('8080', 3000), 8080);
  assert.equal(normalizePort('abc', 3000), 3000);
  assert.equal(normalizePort('70000', 3000), 3000);
});

test('renderDockerEnv writes local origins and credentials', () => {
  const envText = renderDockerEnv({
    publicPort: 8090,
    adminUsername: 'admin',
    adminPassword: 'Admin#Strong123',
    postgresPassword: 'Postgres#Strong123'
  });

  assert.match(envText, /PUBLIC_PORT=8090/);
  assert.match(envText, /ALLOWED_ORIGINS=http:\/\/localhost:8090,http:\/\/127.0.0.1:8090/);
  assert.match(envText, /ADMIN_PASSWORD=Admin#Strong123/);
  assert.match(envText, /POSTGRES_PASSWORD=Postgres#Strong123/);
});

test('buildAccessInfo includes credentials and mode', () => {
  const text = buildAccessInfo({
    version: '4.4.0',
    mode: 'Docker production local',
    url: 'http://127.0.0.1:8080',
    adminUsername: 'admin',
    adminPassword: 'Admin#Strong123',
    logTarget: 'docker compose logs -f'
  });

  assert.match(text, /Digital Impact 4.4.0/);
  assert.match(text, /Mode     : Docker production local/);
  assert.match(text, /utilisateur : admin/);
  assert.match(text, /mot de passe : Admin#Strong123/);
});
