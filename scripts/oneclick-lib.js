const fs = require('fs');
const net = require('net');
const crypto = require('crypto');

function normalizePort(value, fallback) {
  const port = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return fallback;
  return port;
}

function readJsonSafe(filePath, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function generateStrongPassword(length = 18) {
  const pools = {
    lower: 'abcdefghijkmnopqrstuvwxyz',
    upper: 'ABCDEFGHJKLMNPQRSTUVWXYZ',
    digit: '23456789',
    special: '!@#$%*-_=+?'
  };
  const all = Object.values(pools).join('');
  const required = [
    pools.lower[randomIndex(pools.lower.length)],
    pools.upper[randomIndex(pools.upper.length)],
    pools.digit[randomIndex(pools.digit.length)],
    pools.special[randomIndex(pools.special.length)]
  ];
  while (required.length < length) {
    required.push(all[randomIndex(all.length)]);
  }
  return shuffle(required).join('');
}

function randomIndex(max) {
  return crypto.randomInt(0, max);
}

function shuffle(items) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = crypto.randomInt(0, index + 1);
    [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
  }
  return copy;
}

function renderDockerEnv({
  publicPort,
  adminUsername,
  adminPassword,
  postgresPassword,
  composeProjectName = 'digitalimpact_localprod',
  postgresDb = 'digitalimpact',
  postgresUser = 'digitalimpact'
}) {
  const allowedOrigins = [
    `http://localhost:${publicPort}`,
    `http://127.0.0.1:${publicPort}`
  ].join(',');

  return [
    `COMPOSE_PROJECT_NAME=${composeProjectName}`,
    `PUBLIC_PORT=${publicPort}`,
    `ALLOWED_ORIGINS=${allowedOrigins}`,
    'ALLOW_LAN_ORIGINS=false',
    'TRUST_PROXY=true',
    'PORT=3000',
    'HOST=0.0.0.0',
    'DB_DRIVER=postgres',
    'DATABASE_SSL=false',
    'DB_CONNECT_RETRIES=30',
    'DB_CONNECT_RETRY_DELAY_MS=2500',
    'PG_POOL_MAX=10',
    `ADMIN_USERNAME=${adminUsername}`,
    `ADMIN_PASSWORD=${adminPassword}`,
    'ADMIN_FULL_NAME=Administrateur principal',
    'ADMIN_ROLE=Superviseur',
    `POSTGRES_DB=${postgresDb}`,
    `POSTGRES_USER=${postgresUser}`,
    `POSTGRES_PASSWORD=${postgresPassword}`,
    'FORCE_BOOTSTRAP_ADMIN_SYNC=true',
    'OSRM_ENABLED=true',
    'OSRM_URL=http://osrm:5000',
    'OSRM_PROFILE=driving',
    'OSRM_OVERVIEW=full',
    'DEMO_OSRM_URL=http://osrm:5000',
    'DEMO_OSRM_PROFILE=driving',
    'DEMO_REQUIRE_REAL_ROUTER=true',
    'DEMO_ALLOW_MANUAL_FALLBACK=false',
    'DEMO_ROUTING_TIMEOUT_MS=12000',
    'SESSION_TTL_HOURS=8',
    'LOGIN_MAX_FAILS=10',
    'LOGIN_WINDOW_MINUTES=15',
    'IP_RATE_MAX=240',
    'IP_RATE_WINDOW_SECONDS=60'
  ].join('\n') + '\n';
}

function buildAccessInfo({
  version,
  mode,
  url,
  adminUsername,
  adminPassword,
  infoFileName = 'RUNNING_LOCAL_PRODUCTION.txt',
  logTarget,
  firstStart = false
}) {
  const lines = [
    `Digital Impact ${version}`,
    '',
    `Etat     : en marche`,
    `Mode     : ${mode}`,
    `Adresse  : ${url}`,
    '',
    'Identifiants superviseur',
    `- utilisateur : ${adminUsername}`,
    `- mot de passe : ${adminPassword}`,
    '',
    'Demarrage one-click',
    '- clique sur start pour relancer ou rouvrir l\'application',
    '- clique sur stop pour arreter proprement la pile locale',
    `- ce fichier (${infoFileName}) garde les infos d\'acces`,
    ''
  ];

  if (firstStart) {
    lines.push('Premier lancement detecte : garde ce mot de passe local en lieu sur.');
    lines.push('');
  }

  if (logTarget) {
    lines.push(`Logs     : ${logTarget}`);
    lines.push('');
  }

  lines.push('Notes');
  lines.push('- mode Docker = Nginx + application Node.js + PostgreSQL + OSRM local');
  lines.push('- si Docker n\'est pas disponible, le launcher bascule automatiquement sur le mode local integre');
  lines.push('');

  return `${lines.join('\n')}\n`;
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

async function findFreePort(startPort, hostAddress, maxAttempts = 30) {
  for (let offset = 0; offset < maxAttempts; offset += 1) {
    const port = startPort + offset;
    // eslint-disable-next-line no-await-in-loop
    if (await isPortFree(port, hostAddress)) return port;
  }
  throw new Error(`Aucun port libre trouve entre ${startPort} et ${startPort + maxAttempts - 1}.`);
}

module.exports = {
  normalizePort,
  readJsonSafe,
  writeJson,
  ensureDir,
  generateStrongPassword,
  renderDockerEnv,
  buildAccessInfo,
  isPortFree,
  findFreePort
};
