#!/usr/bin/env node
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

const OSRM_URL = 'http://127.0.0.1:5001';
const ROUTE_CHECK = `${OSRM_URL}/route/v1/driving/10.1819,36.8060;10.1830,36.8080?overview=false`;
const GRAPH = 'C:\\osrm-tunisia\\tunisia-latest.osrm';
const BIN = path.join(process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || 'C:\\Users\\user', 'AppData', 'Local'), 'R', 'cache', 'R', 'osrm.backend', 'v26.6.1', 'osrm-routed.exe');

main().catch((error) => {
  console.log('[OSRM] Attention: verification OSRM impossible.');
  console.log(`[OSRM] ${error.message || error}`);
  process.exit(0);
});

async function main() {
  if (await isReachable()) {
    console.log('[OSRM] OK: OSRM Tunisie est deja actif sur http://127.0.0.1:5001');
    return;
  }

  if (process.platform !== 'win32') {
    console.log('[OSRM] Non actif. Lancez OSRM manuellement sur http://127.0.0.1:5001.');
    return;
  }
  if (!fs.existsSync(BIN)) {
    console.log(`[OSRM] Binaire introuvable: ${BIN}`);
    console.log('[OSRM] Lancez R/osrm.backend une fois ou utilisez START_OSRM_TUNISIA.bat apres installation.');
    return;
  }
  if (!fs.existsSync(GRAPH)) {
    console.log(`[OSRM] Graphe introuvable: ${GRAPH}`);
    console.log('[OSRM] Le fichier tunisia-latest.osm.pbf doit etre prepare avec osrm.backend avant la demo.');
    return;
  }

  console.log('[OSRM] Demarrage automatique de OSRM Tunisie sur le port 5001...');
  const psCommand = `& '${BIN.replace(/'/g, "''")}' --algorithm mld --port 5001 '${GRAPH}'`;
  const child = spawn('cmd.exe', ['/c', 'start', 'OSRM Tunisie 5001', 'powershell', '-NoProfile', '-NoExit', '-ExecutionPolicy', 'Bypass', '-Command', psCommand], {
    detached: true,
    stdio: 'ignore'
  });
  child.unref();

  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    // eslint-disable-next-line no-await-in-loop
    if (await isReachable()) {
      console.log('[OSRM] OK: OSRM Tunisie est actif sur http://127.0.0.1:5001');
      return;
    }
    // eslint-disable-next-line no-await-in-loop
    await sleep(900);
  }

  console.log('[OSRM] OSRM n a pas repondu a temps. Gardez la fenetre OSRM ouverte puis relancez start.bat.');
}

function isReachable() {
  return new Promise((resolve) => {
    const req = http.get(ROUTE_CHECK, { headers: { Accept: 'application/json' } }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        resolve(Boolean(res.statusCode && res.statusCode >= 200 && res.statusCode < 500 && /"code"\s*:\s*"Ok"/.test(body)));
      });
    });
    req.on('error', () => resolve(false));
    req.setTimeout(1500, () => { req.destroy(); resolve(false); });
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
