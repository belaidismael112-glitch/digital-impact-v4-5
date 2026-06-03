#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const { spawn, spawnSync } = require('child_process');
const {
  normalizePort,
  readJsonSafe,
  writeJson,
  ensureDir,
  generateStrongPassword,
  buildAccessInfo,
  findFreePort
} = require('./oneclick-lib');

const VERSION = '4.5.0';
const rootDir = path.resolve(__dirname, '..');
require('../src/env').loadEnvFile(rootDir);
const runtimeDir = path.join(rootDir, '.runtime');
const stateFile = path.join(runtimeDir, 'launcher-state.json');
const secretsFile = path.join(runtimeDir, 'oneclick-secrets.json');
const infoFile = path.join(rootDir, 'RUNNING_LOCAL_PRODUCTION.txt');
const localLogFile = path.join(runtimeDir, 'local-server.log');
const localOsrmLogFile = path.join(runtimeDir, 'local-osrm.log');

main().catch((error) => {
  console.error('\n❌ Demarrage one-click impossible');
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});

async function main() {
  ensureDir(runtimeDir);
  const state = readJsonSafe(stateFile, {});
  const secrets = loadOrCreateSecrets();
  const preferredLocalPort = normalizePort(state.localPort, 3000);

  console.log('');
  console.log(' ================================================');
  console.log(`  Digital Impact V${VERSION} - Local sans Docker`);
  console.log(' ================================================');
  console.log('');

  if (await reopenIfAlreadyRunning(state)) return;

  const osrm = await resolveOsrmMode(state);
  const routing = resolveRoutingMode(osrm);
  await startLocalMode({ secrets, preferredPort: preferredLocalPort, osrm, routing });
}

function loadOrCreateSecrets() {
  const existing = readJsonSafe(secretsFile, {});
  const envUsername = String(process.env.ADMIN_USERNAME || '').trim();
  const envPassword = String(process.env.ADMIN_PASSWORD || '').trim();
  const hasEnvPassword = Boolean(envPassword) && !isPlaceholderPassword(envPassword);
  const secrets = {
    createdAt: existing.createdAt || new Date().toISOString(),
    adminUsername: envUsername || existing.adminUsername || 'admin',
    adminPassword: hasEnvPassword ? envPassword : (existing.adminPassword || generateStrongPassword(18))
  };
  const changed = existing.adminUsername !== secrets.adminUsername || existing.adminPassword !== secrets.adminPassword;
  const firstStart = !existing.adminPassword;
  if (firstStart || changed) {
    secrets.updatedAt = new Date().toISOString();
    writeJson(secretsFile, secrets);
  }
  secrets.firstStart = firstStart;
  return secrets;
}

function isPlaceholderPassword(value) {
  const text = String(value || '').trim().toLowerCase();
  if (!text) return true;
  return new Set([
    'changeme123!',
    'changeme',
    'change_this_admin_password',
    'your_strong_admin_password_here',
    'admin123',
    'password'
  ]).has(text);
}

async function reopenIfAlreadyRunning(state) {
  if (!state || state.mode !== 'local' || !state.localPort) return false;
  const url = `http://127.0.0.1:${state.localPort}`;
  if (isPidRunning(state.pid) && await waitForHttpOk(`${url}/api/health`, 1500, 1)) {
    console.log(`✅ Application locale deja active sur ${url}`);
    openTarget(url);
    maybeOpenAccessFile();
    return true;
  }
  return false;
}

async function resolveOsrmMode(state) {
  const explicitOsrm = String(process.env.OSRM_ENABLED || '').trim().toLowerCase() === 'true';

  // Production locale: priorité au OSRM Tunisie local préparé sur le port 5001.
  // On ne bascule jamais automatiquement vers un serveur public pour éviter les faux trajets,
  // les limites HTTP 429 et les itinéraires incohérents pendant une vidéo demo.
  const rawUrls = [
    process.env.OSRM_URL,
    process.env.DEMO_OSRM_URL,
    'http://127.0.0.1:5001',
    'http://127.0.0.1:5000'
  ].map((value) => trimSlash(String(value || '').trim())).filter(Boolean);
  const seen = new Set();
  const candidates = rawUrls
    .filter((url) => {
      if (seen.has(url)) return false;
      seen.add(url);
      return true;
    })
    .map((url) => ({
      mode: url.includes(':5001') ? 'osrm-tunisie-5001' : (explicitOsrm ? 'custom' : 'auto-detect'),
      url,
      note: url.includes(':5001')
        ? 'OSRM Tunisie local detecte sur le port 5001.'
        : 'Service OSRM local detecte.'
    }));

  for (const candidate of candidates) {
    // eslint-disable-next-line no-await-in-loop
    if (await isOsrmReachable(candidate.url)) return { enabled: true, ...candidate };
  }

  return {
    enabled: false,
    mode: 'osrm-tunisie-indisponible',
    url: '',
    note: 'OSRM Tunisie non joignable. La Démo GPS refusera un faux trajet; lancez START_OSRM_TUNISIA.bat puis relancez start.bat.'
  };
}

function resolveRoutingMode(osrm) {
  const orsKey = String(process.env.ORS_API_KEY || '').trim();
  const explicitProvider = String(process.env.ROUTING_PROVIDER || '').trim().toLowerCase();
  if (explicitProvider === 'ors' && orsKey) {
    return { provider: 'ors', baseUrl: process.env.ROUTING_BASE_URL || 'https://api.openrouteservice.org', orsKey };
  }
  if (!explicitProvider && orsKey) {
    return { provider: 'ors', baseUrl: process.env.ROUTING_BASE_URL || 'https://api.openrouteservice.org', orsKey };
  }
  if (osrm.enabled) return { provider: 'osrm', baseUrl: '', orsKey: '' };
  return { provider: 'raw', baseUrl: process.env.ROUTING_BASE_URL || 'https://api.openrouteservice.org', orsKey };
}

async function startLocalMode({ secrets, preferredPort, osrm, routing }) {
  ensureNodeDeps();

  const port = await findFreePort(preferredPort, '127.0.0.1', 30);
  const url = `http://127.0.0.1:${port}`;

  fs.mkdirSync(runtimeDir, { recursive: true });
  const out = fs.openSync(localLogFile, 'a');
  const err = fs.openSync(localLogFile, 'a');
  const child = spawn(process.execPath, ['server.js'], {
    cwd: rootDir,
    detached: true,
    stdio: ['ignore', out, err],
    env: {
      ...process.env,
      NODE_ENV: 'production',
      DB_DRIVER: 'json',
      HOST: '127.0.0.1',
      PORT: String(port),
      ALLOW_LAN_ORIGINS: 'false',
      TRUST_PROXY: 'false',
      ADMIN_USERNAME: secrets.adminUsername,
      ADMIN_PASSWORD: secrets.adminPassword,
      FORCE_BOOTSTRAP_ADMIN_SYNC: 'true',
      ADMIN_FULL_NAME: 'Administrateur principal',
      ADMIN_ROLE: 'Superviseur',
      DEFAULT_AGENT_USERNAME: 'user',
      DEFAULT_AGENT_PASSWORD: 'User12345!',
      DEFAULT_AGENT_FULL_NAME: 'Utilisateur agent',
      DEFAULT_AGENT_ROLE: 'Agent terrain',
      DEFAULT_AGENT_DEVICE: 'Terminal mobile',
      FORCE_BOOTSTRAP_AGENT_SYNC: 'true',
      ROUTING_PROVIDER: routing.provider,
      ROUTING_BASE_URL: routing.baseUrl || 'https://api.openrouteservice.org',
      ORS_API_KEY: routing.orsKey || '',
      ORS_PROFILE: process.env.ORS_PROFILE || 'driving-car',
      ROUTING_TIMEOUT_MS: process.env.ROUTING_TIMEOUT_MS || '12000',
      OSRM_ENABLED: osrm.enabled ? 'true' : 'false',
      OSRM_URL: osrm.url || 'http://127.0.0.1:5000',
      DEMO_OSRM_URL: osrm.enabled ? (osrm.url || 'http://127.0.0.1:5000') : (process.env.DEMO_OSRM_URL || 'https://router.project-osrm.org'),
      DEMO_OSRM_PROFILE: process.env.DEMO_OSRM_PROFILE || 'driving',
      DEMO_REQUIRE_REAL_ROUTER: 'true',
      DEMO_ALLOW_MANUAL_FALLBACK: 'false',
      DEMO_ROUTING_TIMEOUT_MS: process.env.DEMO_ROUTING_TIMEOUT_MS || process.env.ROUTING_TIMEOUT_MS || '12000'
    }
  });
  child.unref();
  fs.closeSync(out);
  fs.closeSync(err);

  const ready = await waitForHttpOk(`${url}/api/health`, 30_000, 20);
  if (!ready) {
    throw new Error(`Le serveur local n'a pas repondu a temps sur ${url}/api/health.`);
  }

  const accessInfo = buildAccessInfo({
    version: VERSION,
    mode: `Local integre sans Docker${osrm.enabled ? ` + OSRM ${osrm.mode}` : ''}`,
    url,
    adminUsername: secrets.adminUsername,
    adminPassword: secrets.adminPassword,
    infoFileName: path.basename(infoFile),
    logTarget: localLogFile,
    firstStart: secrets.firstStart
  }) + `\n\nRouting\n-------\nmode : ${osrm.mode}\nservice : ${osrm.url || 'aucun'}\nnote : ${osrm.note}\nlogs osrm locaux : ${localOsrmLogFile}\n`;
  fs.writeFileSync(infoFile, accessInfo, 'utf8');

  writeJson(stateFile, {
    mode: 'local',
    pid: child.pid,
    localPort: port,
    logFile: localLogFile,
    osrm,
    updatedAt: new Date().toISOString()
  });

  console.log('✅ Application locale operationnelle.');
  console.log(`   Acces : ${url}`);
  console.log(`   Routing : ${osrm.mode}${osrm.url ? ` -> ${osrm.url}` : ''}`);
  console.log(`   Logs  : ${localLogFile}`);
  console.log(`   Fichier infos : ${infoFile}`);
  console.log('');

  openTarget(url);
  maybeOpenAccessFile();
}

function ensureNodeDeps() {
  if (fs.existsSync(path.join(rootDir, 'node_modules'))) return;
  console.log('📦 Dependances absentes -> installation locale...');
  const command = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const result = spawnSync(command, ['install', '--omit=dev'], {
    cwd: rootDir,
    stdio: 'inherit'
  });
  if (result.status !== 0) {
    throw new Error('Installation npm impossible.');
  }
}

function isPidRunning(pid) {
  if (!pid || !Number.isInteger(Number(pid))) return false;
  try {
    process.kill(Number(pid), 0);
    return true;
  } catch {
    return false;
  }
}

function maybeOpenAccessFile() {
  if (!fs.existsSync(infoFile)) return;
  openTarget(infoFile);
}

function openTarget(target) {
  try {
    if (isHttpTarget(target) && openUrlInDesktopMode(target)) {
      return;
    }

    if (process.platform === 'win32') {
      const child = spawn('cmd', ['/c', 'start', '', target], { detached: true, stdio: 'ignore' });
      child.unref();
      return;
    }
    const command = process.platform === 'darwin' ? 'open' : 'xdg-open';
    const child = spawn(command, [target], { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
  } catch {
    // cible optionnelle
  }
}

function isHttpTarget(target) {
  return /^https?:\/\//i.test(String(target || ''));
}

function openUrlInDesktopMode(url) {
  const launch = resolveDesktopBrowserLaunch(url);
  if (!launch) return false;

  try {
    const child = spawn(launch.command, launch.args, { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

function resolveDesktopBrowserLaunch(url) {
  if (process.platform === 'win32') {
    const candidates = [
      path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe')
    ];
    const match = candidates.find((candidate) => fs.existsSync(candidate));
    return match ? { command: match, args: [`--app=${url}`] } : null;
  }

  if (process.platform === 'darwin') {
    const apps = [
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium'
    ];
    const match = apps.find((candidate) => fs.existsSync(candidate));
    return match ? { command: match, args: [`--app=${url}`] } : null;
  }

  const candidates = [
    'microsoft-edge',
    'google-chrome',
    'google-chrome-stable',
    'chromium-browser',
    'chromium'
  ];
  for (const command of candidates) {
    if (commandWorks(command, ['--version'])) {
      return { command, args: [`--app=${url}`] };
    }
  }

  return null;
}

function commandWorks(command, args) {
  const result = spawnSync(command, args, { stdio: 'ignore' });
  return !result.error && result.status === 0;
}

function waitForHttpOk(url, timeoutMs = 30_000, maxAttempts = 30) {
  const deadline = Date.now() + timeoutMs;
  let attempts = 0;

  return new Promise((resolve) => {
    const tick = () => {
      attempts += 1;
      const request = http.get(url, (response) => {
        response.resume();
        if (response.statusCode && response.statusCode >= 200 && response.statusCode < 500) {
          resolve(true);
          return;
        }
        scheduleNext();
      });
      request.on('error', scheduleNext);
      request.setTimeout(2500, () => request.destroy());
    };

    const scheduleNext = () => {
      if (Date.now() >= deadline || attempts >= maxAttempts) {
        resolve(false);
        return;
      }
      setTimeout(tick, 1500);
    };

    tick();
  });
}

function isOsrmReachable(baseUrl) {
  const trimmed = trimSlash(baseUrl);
  const target = `${trimmed}/route/v1/driving/10.180000,36.800000;10.190000,36.810000?overview=false`;
  return new Promise((resolve) => {
    const client = target.startsWith('https:') ? https : http;
    const request = client.get(target, { headers: { Accept: 'application/json' } }, (response) => {
      response.resume();
      resolve(Boolean(response.statusCode && response.statusCode >= 200 && response.statusCode < 500));
    });
    request.on('error', () => resolve(false));
    request.setTimeout(4000, () => {
      request.destroy();
      resolve(false);
    });
  });
}

function trimSlash(value) {
  return String(value || '').replace(/\/+$/, '');
}
