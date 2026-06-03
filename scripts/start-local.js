#!/usr/bin/env node
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');

const rootDir = path.resolve(__dirname, '..');
const host = '127.0.0.1';
const requestedPort = normalizePort(process.env.PORT, 3000);

main().catch((error) => {
  console.error('\n❌ Demarrage local impossible');
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});

async function main() {
  const port = await findFreePort(requestedPort, host, 30);
  const url = `http://${host}:${port}`;

  process.env.DB_DRIVER = 'json';
  process.env.HOST = host;
  process.env.PORT = String(port);
  process.env.ALLOW_LAN_ORIGINS = 'false';
  process.env.TRUST_PROXY = 'false';
  delete process.env.DATABASE_URL;
  delete process.env.DATABASE_SSL;

  console.log('');
  console.log(' ================================================');
  console.log('  Digital Impact V4.5.0 - Local direct');
  console.log(' ================================================');
  console.log('  Mode     : JSON local');
  console.log(`  Adresse  : ${url}`);
  if (port !== requestedPort) {
    console.log(`  Note     : le port ${requestedPort} est occupe, utilisation de ${port}`);
  }
  console.log('');

  const child = spawn(process.execPath, ['server.js'], {
    cwd: rootDir,
    env: process.env,
    stdio: ['inherit', 'pipe', 'pipe']
  });

  let browserOpened = false;
  child.stdout.on('data', (chunk) => {
    process.stdout.write(chunk);
    if (!browserOpened && String(chunk).includes('demarrage reussi')) {
      browserOpened = true;
      openBrowser(url);
    }
  });

  child.stderr.on('data', (chunk) => {
    process.stderr.write(chunk);
  });

  child.on('exit', (code) => {
    process.exit(code ?? 0);
  });

  forwardSignal('SIGINT', child);
  forwardSignal('SIGTERM', child);
}

function normalizePort(value, fallback) {
  const port = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return fallback;
  return port;
}

async function findFreePort(startPort, hostAddress, maxAttempts) {
  for (let offset = 0; offset < maxAttempts; offset += 1) {
    const port = startPort + offset;
    // eslint-disable-next-line no-await-in-loop
    if (await isPortFree(port, hostAddress)) return port;
  }
  throw new Error(`Aucun port libre trouve entre ${startPort} et ${startPort + maxAttempts - 1}.`);
}

function isPortFree(port, hostAddress) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => {
      server.close(() => resolve(true));
    });
    server.listen(port, hostAddress);
  });
}

function openBrowser(url) {
  const platform = process.platform;
  try {
    if (platform === 'win32') {
      const child = spawn('cmd', ['/c', 'start', '', url], {
        detached: true,
        stdio: 'ignore'
      });
      child.unref();
      return;
    }

    const command = platform === 'darwin' ? 'open' : 'xdg-open';
    const child = spawn(command, [url], {
      detached: true,
      stdio: 'ignore'
    });
    child.on('error', () => {});
    child.unref();
  } catch {
    // navigateur optionnel
  }
}

function forwardSignal(signal, child) {
  process.on(signal, () => {
    if (!child.killed) child.kill(signal);
  });
}
