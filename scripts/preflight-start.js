#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const rootDir = path.resolve(__dirname, '..');
const runtimeDir = path.join(rootDir, '.runtime');
const stateFile = path.join(runtimeDir, 'launcher-state.json');

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}
function isPidRunning(pid) {
  try { process.kill(Number(pid), 0); return true; } catch { return false; }
}
function killPid(pid) {
  if (!pid) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/F', '/PID', String(pid)], { stdio: 'ignore' });
  } else {
    try { process.kill(Number(pid), 'SIGTERM'); } catch {}
  }
}
function killWindowsPort3000() {
  if (process.platform !== 'win32') return;
  const ps = `
$ErrorActionPreference='SilentlyContinue'
$ports = @(3000)
foreach ($p in $ports) {
  Get-NetTCPConnection -LocalPort $p -State Listen | ForEach-Object {
    $pidValue = $_.OwningProcess
    if ($pidValue -and $pidValue -ne $PID) {
      $proc = Get-Process -Id $pidValue -ErrorAction SilentlyContinue
      if ($proc -and ($proc.ProcessName -match 'node|npm|cmd|powershell')) {
        Stop-Process -Id $pidValue -Force -ErrorAction SilentlyContinue
      }
    }
  }
}
`;
  spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], { stdio: 'ignore' });
}
function ensureEnvDefaults() {
  const envPath = path.join(rootDir, '.env');
  let text = '';
  try { text = fs.readFileSync(envPath, 'utf8'); } catch {}
  const defaults = {
    HOST: '127.0.0.1',
    PORT: '3000',
    DB_DRIVER: 'json',
    ALLOW_LAN_ORIGINS: 'true',
    ADMIN_USERNAME: 'admin',
    ADMIN_PASSWORD: 'DigitalImpactAdmin!2026',
    ADMIN_FULL_NAME: 'Administrateur principal',
    ADMIN_ROLE: 'Superviseur',
    FORCE_BOOTSTRAP_ADMIN_SYNC: 'true',
    DEFAULT_AGENT_USERNAME: 'user',
    DEFAULT_AGENT_PASSWORD: 'User12345!',
    DEFAULT_AGENT_FULL_NAME: 'Utilisateur agent',
    DEFAULT_AGENT_ROLE: 'Agent terrain',
    DEFAULT_AGENT_DEVICE: 'Terminal mobile',
    FORCE_BOOTSTRAP_AGENT_SYNC: 'true',
    ROUTING_PROVIDER: 'osrm',
    ROUTING_BASE_URL: '',
    OSRM_ENABLED: 'true',
    OSRM_URL: 'http://127.0.0.1:5001',
    DEMO_OSRM_URL: 'http://127.0.0.1:5001',
    DEMO_OSRM_PROFILE: 'driving',
    DEMO_REQUIRE_REAL_ROUTER: 'true',
    DEMO_ALLOW_MANUAL_FALLBACK: 'false',
    DEMO_ROUTING_TIMEOUT_MS: '12000'
  };
  const lines = text.split(/\r?\n/).filter((line) => line.length);
  const present = new Set();
  const out = lines.map((line) => {
    const match = line.match(/^([A-Z0-9_]+)=/);
    if (!match) return line;
    const key = match[1];
    if (Object.prototype.hasOwnProperty.call(defaults, key)) {
      present.add(key);
      return `${key}=${defaults[key]}`;
    }
    present.add(key);
    return line;
  });
  for (const [key, value] of Object.entries(defaults)) {
    if (!present.has(key)) out.push(`${key}=${value}`);
  }
  fs.writeFileSync(envPath, out.join('\n') + '\n', 'utf8');
}

const state = readJson(stateFile);
if (state && state.pid && isPidRunning(state.pid)) killPid(state.pid);
try { fs.rmSync(stateFile, { force: true }); } catch {}
killWindowsPort3000();
ensureEnvDefaults();
console.log('[OK] demarrage propre prepare: admin + user synchronises');
