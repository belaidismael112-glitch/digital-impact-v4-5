#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const http = require('http');
const { readJsonSafe } = require('./oneclick-lib');

const rootDir = path.resolve(__dirname, '..');
const runtimeDir = path.join(rootDir, '.runtime');
const stateFile = path.join(runtimeDir, 'launcher-state.json');
const infoFile = path.join(rootDir, 'RUNNING_LOCAL_PRODUCTION.txt');

main().catch((error) => {
  console.error('\n❌ Statut indisponible');
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});

async function main() {
  const state = readJsonSafe(stateFile, {});
  if (!state.mode) {
    console.log('Digital Impact one-click : aucun service detecte.');
    return;
  }

  if (state.mode === 'docker') {
    const url = `http://127.0.0.1:${state.publicPort}`;
    const ok = await probe(`${url}/healthz`);
    console.log(`Mode   : docker`);
    console.log(`URL    : ${url}`);
    console.log(`Etat   : ${ok ? 'en marche' : 'non repondant'}`);
    if (fs.existsSync(infoFile)) console.log(`Infos  : ${infoFile}`);
    return;
  }

  if (state.mode === 'local') {
    const url = `http://127.0.0.1:${state.localPort}`;
    const ok = await probe(`${url}/api/health`);
    console.log(`Mode   : local fallback`);
    console.log(`URL    : ${url}`);
    console.log(`Etat   : ${ok ? 'en marche' : 'non repondant'}`);
    if (state.logFile) console.log(`Logs   : ${state.logFile}`);
    if (fs.existsSync(infoFile)) console.log(`Infos  : ${infoFile}`);
  }
}

function probe(url) {
  return new Promise((resolve) => {
    const request = http.get(url, (response) => {
      response.resume();
      resolve(Boolean(response.statusCode && response.statusCode >= 200 && response.statusCode < 500));
    });
    request.on('error', () => resolve(false));
    request.setTimeout(2000, () => request.destroy());
  });
}
