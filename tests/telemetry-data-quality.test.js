const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
const server = fs.readFileSync(path.join(root, 'src', 'app.js'), 'utf8');

test('telemetry panel shows source and a clear data-quality note', () => {
  assert.match(html, /id="sourceValue"/);
  assert.match(html, />Source<\/span>/);
  assert.match(html, /id="telemetryNote"/);
  assert.match(app, /function fmtSource/);
  assert.match(app, /function isFreshTelemetry/);
  assert.match(app, /GPS réel/);
  assert.match(app, /Démo GPS \(OSRM\)/);
  assert.match(app, /telemetryNoteForSource/);
  assert.match(app, /dernière position enregistrée/);
});

test('telemetry formatting validates coordinates, speed, battery and status', () => {
  assert.match(app, /fmtCoord\(live\.lat, 'lat'\)/);
  assert.match(app, /fmtCoord\(live\.lng, 'lng'\)/);
  assert.match(app, /n >= 0 && n <= 100 \? `\$\{Math\.round\(n\)\} %` : '—'/);
  assert.match(app, /fmtStatus\(user\.status \|\| state\.currentStatus \|\| 'active'\)/);
  assert.match(app, /active: 'Actif'/);
  assert.match(app, /pause: 'Pause'/);
  assert.match(app, /alert: 'Alerte'/);
});

test('server stores only sane telemetry ranges and known sources', () => {
  assert.match(server, /function sanitizeTelemetryNumber/);
  assert.match(server, /function sanitizeSource/);
  assert.match(server, /\['gps', 'demo', 'osrm-demo', 'history'\]\.includes\(source\)/);
  assert.match(server, /accuracy: sanitizeTelemetryNumber\(payload\.accuracy, 0, 5000\)/);
  assert.match(server, /speed: sanitizeTelemetryNumber\(payload\.speed, 0, 90\)/);
  assert.match(server, /heading: sanitizeTelemetryNumber\(payload\.heading, 0, 360\)/);
  assert.match(server, /battery: sanitizeTelemetryNumber\(payload\.battery, 0, 100\)/);
});
