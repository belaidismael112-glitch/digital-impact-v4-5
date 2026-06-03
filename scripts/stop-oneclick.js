#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { readJsonSafe } = require('./oneclick-lib');

const rootDir = path.resolve(__dirname, '..');
const runtimeDir = path.join(rootDir, '.runtime');
const stateFile = path.join(runtimeDir, 'launcher-state.json');

main().catch((error) => {
  console.error('\n❌ Arret impossible');
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});

async function main() {
  const state = readJsonSafe(stateFile, {});

  if (state.mode === 'docker') {
    const docker = detectDockerCompose();
    if (!docker) {
      throw new Error('Docker Compose n\'est pas disponible pour arreter la pile locale.');
    }
    console.log('🛑 Arret de la stack Docker locale...');
    await runCommand(docker.command, [...docker.args, '--env-file', state.envFile || path.join(runtimeDir, 'oneclick.env'), 'down']);
    cleanupState();
    console.log('✅ Stack Docker arretee.');
    return;
  }

  if (state.mode === 'local' && state.pid) {
    console.log('🛑 Arret du serveur local integre...');
    await stopLocalPid(Number(state.pid));
    cleanupState();
    console.log('✅ Serveur local arrete.');
    return;
  }

  console.log('ℹ️  Aucun service Digital Impact one-click detecte en cours.');
}

function cleanupState() {
  try {
    fs.rmSync(stateFile, { force: true });
  } catch {
    // ignore
  }
}

function detectDockerCompose() {
  if (commandWorks('docker', ['compose', 'version'])) return { command: 'docker', args: ['compose'] };
  if (commandWorks('docker-compose', ['version'])) return { command: 'docker-compose', args: [] };
  return null;
}

function commandWorks(command, args) {
  try {
    const child = spawnSync(command, args, { stdio: 'ignore' });
    return !child.error && child.status === 0;
  } catch {
    return false;
  }
}

async function stopLocalPid(pid) {
  if (!pid || !Number.isInteger(pid)) return;
  if (!isPidRunning(pid)) return;

  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    return;
  }

  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (!isPidRunning(pid)) return;
    // eslint-disable-next-line no-await-in-loop
    await sleep(300);
  }

  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // ignore
  }
}

function isPidRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function runCommand(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: rootDir,
      stdio: 'inherit'
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) return resolve();
      return reject(new Error(`${command} ${args.join(' ')} a echoue avec le code ${code}.`));
    });
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
