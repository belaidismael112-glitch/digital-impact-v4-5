const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const rootDir = path.resolve(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(rootDir, relativePath), 'utf8');

test('Dockerfile is production-safe for the Node app', () => {
  const dockerfile = read('Dockerfile');
  assert.match(dockerfile, /FROM node:20-alpine AS deps/);
  assert.match(dockerfile, /npm ci --omit=dev/);
  assert.match(dockerfile, /COPY src \.\/src/);
  assert.match(dockerfile, /COPY public \.\/public/);
  assert.match(dockerfile, /USER app/);
  assert.match(dockerfile, /HEALTHCHECK[\s\S]+\/api\/health/);
  assert.doesNotMatch(dockerfile, /COPY \. \.\//, 'Docker image should not copy the whole project including runtime secrets');
});

test('docker-compose stack is clean and uses host OSRM Tunisia by default', () => {
  const compose = read('docker-compose.yml');
  assert.match(compose, /^services:\n/m);
  assert.match(compose, /^  postgres:/m);
  assert.match(compose, /^  app:/m);
  assert.match(compose, /^  nginx:/m);
  assert.match(compose, /postgres_data:/);
  assert.match(compose, /host\.docker\.internal:5001/);
  assert.match(compose, /DEMO_REQUIRE_REAL_ROUTER: \$\{DEMO_REQUIRE_REAL_ROUTER:-true\}/);
  assert.match(compose, /DEMO_ALLOW_MANUAL_FALLBACK: \$\{DEMO_ALLOW_MANUAL_FALLBACK:-false\}/);
  assert.doesNotMatch(compose, /depends_on:\n\s+osrm:\n\s+image:/, 'compose file must not contain duplicated malformed osrm block');
});

test('optional Docker OSRM files document real graph preparation', () => {
  const osrmCompose = read('docker-compose.osrm.yml');
  const prepareCompose = read('docker-compose.osrm-prepare.yml');
  assert.match(osrmCompose, /osrm-routed/);
  assert.match(osrmCompose, /tunisia-latest\.osrm/);
  assert.match(osrmCompose, /OSRM_URL: http:\/\/osrm:5000/);
  assert.match(prepareCompose, /osrm-extract/);
  assert.match(prepareCompose, /osrm-partition/);
  assert.match(prepareCompose, /osrm-customize/);
});

test('CI/CD workflows run tests, validate docker compose, build and publish image on release', () => {
  const ci = read('.github/workflows/ci.yml');
  const release = read('.github/workflows/docker-release.yml');
  assert.match(ci, /npm test/);
  assert.match(ci, /docker compose config/);
  assert.match(ci, /docker build -t digital-impact-v4:ci \./);
  assert.match(release, /ghcr\.io/);
  assert.match(release, /docker\/build-push-action@v6/);
  assert.match(release, /tags:\n\s+- 'v\*\.\*\.\*'/);
});
