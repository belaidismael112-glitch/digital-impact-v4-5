const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

test('exporter trajet downloads the currently displayed demo or OSRM route, not only raw history', () => {
  const source = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
  assert.match(source, /async function exportMyRoute\(\)/);
  assert.match(source, /buildCurrentRouteExport/);
  assert.match(source, /state\.demoVisual\?\.active/);
  assert.match(source, /state\.routeSegments/);
  assert.match(source, /rapport-trajet/);
  assert.match(source, /text\/csv;charset=utf-8/);
  assert.doesNotMatch(source, /if \(!state\.myHistory\.length\) return showToast\('Aucun trajet à exporter\.'/);
});

test('local startup is configured for OSRM Tunisia on port 5001', () => {
  const env = fs.readFileSync(path.join(root, '.env'), 'utf8');
  const startBat = fs.readFileSync(path.join(root, 'start.bat'), 'utf8');
  const oneClick = fs.readFileSync(path.join(root, 'scripts', 'start-oneclick.js'), 'utf8');
  assert.match(env, /ROUTING_PROVIDER=osrm/);
  assert.match(env, /OSRM_ENABLED=true/);
  assert.match(env, /OSRM_URL=http:\/\/127\.0\.0\.1:5001/);
  assert.match(env, /DEMO_OSRM_URL=http:\/\/127\.0\.0\.1:5001/);
  assert.match(startBat, /ensure-osrm-tunisia\.js/);
  assert.match(oneClick, /osrm-tunisie-5001/);
});
