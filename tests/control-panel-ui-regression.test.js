const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');

test('pilotage controls are present in the UI', () => {
  assert.match(html, /id="followToggle"/);
  assert.match(html, /Suivre ma position/);
  assert.match(html, /id="motionToggle"/);
  assert.match(html, /Animation/);
  assert.match(html, /id="activeBtn"/);
  assert.match(html, />Actif<\/button>/);
  assert.match(html, /id="pauseBtn"/);
  assert.match(html, />Pause<\/button>/);
  assert.match(html, /id="recenterBtn"/);
  assert.match(html, />Recentrer<\/button>/);
});

test('suivre ma position controls live map following', () => {
  assert.match(app, /el\.followToggle\.addEventListener\('change'/);
  assert.match(app, /state\.followMe = el\.followToggle\.checked/);
  assert.match(app, /state\.followMe && state\.map && !state\.userMovedMap/);
  assert.match(app, /state\.map\.panTo\(\[lat, lng\], \{ animate: state\.enhancedMotion \}\)/);
});

test('animation toggle controls enhanced motion and reduced-motion mode', () => {
  assert.match(app, /el\.motionToggle\.addEventListener\('change'/);
  assert.match(app, /state\.enhancedMotion = el\.motionToggle\.checked/);
  assert.match(app, /document\.body\.classList\.toggle\('reduce-motion', !state\.enhancedMotion\)/);
});

test('actif starts real GPS tracking and emits current position when available', () => {
  assert.match(app, /el\.activeBtn\.addEventListener\('click'/);
  assert.match(app, /state\.currentStatus = 'active'/);
  assert.match(app, /startTracking\(\)/);
  assert.match(app, /navigator\.geolocation\.watchPosition/);
  assert.match(app, /emitTrack\(state\.profile\.live, 'gps'\)/);
});

test('pause stops GPS tracking and records pause state', () => {
  assert.match(app, /el\.pauseBtn\.addEventListener\('click'/);
  assert.match(app, /state\.currentStatus = 'pause'/);
  assert.match(app, /emitTrack\(state\.profile\.live, 'gps'\)/);
  assert.match(app, /stopTracking\(\)/);
  assert.match(app, /navigator\.geolocation\.clearWatch\(state\.watchId\)/);
});

test('recentrer returns the map to the current user live coordinates', () => {
  assert.match(app, /el\.recenterBtn\.addEventListener\('click'/);
  assert.match(app, /state\.users\.find\(u => u\.id === state\.profile\?\.id\)/);
  assert.match(app, /state\.userMovedMap = false/);
  assert.match(app, /state\.map\.setView\(\[me\.live\.lat, me\.live\.lng\], 16, \{ animate: true \}\)/);
});
