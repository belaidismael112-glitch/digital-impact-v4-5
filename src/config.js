const path = require('path');
const { loadEnvFile } = require('./env');

function toInt(value, fallback) {
  const num = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(num) ? num : fallback;
}

function toBool(value, fallback) {
  if (typeof value === 'undefined') return fallback;
  const normalized = String(value).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return fallback;
}

function normalizeText(value, fallback = '') {
  const text = String(value ?? '').trim();
  return text || fallback;
}

function parseCsv(value) {
  return String(value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function isPlaceholderPassword(value) {
  const text = String(value ?? '').trim();
  if (!text) return true;
  return [
    'changeme123!',
    'changeme',
    'change_this_admin_password',
    'your_strong_admin_password_here',
    'admin123',
    'password'
  ].includes(text.toLowerCase());
}

function isLoopbackHost(host) {
  return ['localhost', '127.0.0.1', '::1', '0.0.0.0'].includes(String(host || '').toLowerCase());
}

function isPrivateIpv4(host) {
  const match = String(host || '').match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return false;
  const parts = match.slice(1).map((part) => Number(part));
  if (parts.some((part) => part < 0 || part > 255)) return false;
  const [a, b] = parts;
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 169 && b === 254) return true;
  return false;
}

function isPrivateIpv6(host) {
  const normalized = String(host || '').toLowerCase();
  return normalized === '::1' || normalized.startsWith('fc') || normalized.startsWith('fd');
}

function isSingleLabelHostname(host) {
  return /^[a-z0-9-]+$/i.test(String(host || '')) && !String(host || '').includes('.');
}

function isAllowedNetworkHost(host, allowLanOrigins = true) {
  const normalized = String(host || '').toLowerCase();
  if (!normalized) return false;
  if (isLoopbackHost(normalized)) return true;
  if (!allowLanOrigins) return false;
  return isPrivateIpv4(normalized) || isPrivateIpv6(normalized) || normalized.endsWith('.local') || isSingleLabelHostname(normalized);
}

function normalizeOrigin(origin) {
  try {
    return new URL(String(origin)).origin;
  } catch {
    return null;
  }
}

function createOriginChecker({ allowLanOrigins = true, allowedOrigins = [] } = {}) {
  const exactAllowed = new Set(allowedOrigins.map(normalizeOrigin).filter(Boolean));

  return function isAllowedOrigin(origin) {
    if (!origin) return true;
    const normalizedOrigin = normalizeOrigin(origin);
    if (!normalizedOrigin) return false;
    if (exactAllowed.has(normalizedOrigin)) return true;

    try {
      const parsed = new URL(normalizedOrigin);
      if (!['http:', 'https:'].includes(parsed.protocol)) return false;
      return isAllowedNetworkHost(parsed.hostname, allowLanOrigins);
    } catch {
      return false;
    }
  };
}

function createConfig({ rootDir = path.resolve(__dirname, '..') } = {}) {
  loadEnvFile(rootDir);

  const allowLanOrigins = toBool(process.env.ALLOW_LAN_ORIGINS, true);
  const adminPassword = normalizeText(process.env.ADMIN_PASSWORD);
  const dataDirEnv = normalizeText(process.env.DATA_DIR);
  const dbFileEnv = normalizeText(process.env.DB_FILE);
  const dataDir = dataDirEnv
    ? path.resolve(rootDir, dataDirEnv)
    : path.join(rootDir, 'data');
  const dbFile = dbFileEnv
    ? path.resolve(rootDir, dbFileEnv)
    : path.join(dataDir, 'db.json');
  const allowedOrigins = parseCsv(process.env.ALLOWED_ORIGINS);
  const dbDriver = normalizeText(process.env.DB_DRIVER, 'json').toLowerCase() === 'postgres' ? 'postgres' : 'json';

  return {
    appName: 'Digital Impact V4.5.0',
    rootDir,
    publicDir: path.join(rootDir, 'public'),
    dataDir,
    dbFile,
    host: normalizeText(process.env.HOST, allowLanOrigins ? '0.0.0.0' : '127.0.0.1'),
    port: toInt(process.env.PORT, 3000),
    allowLanOrigins,
    allowedOrigins,
    isAllowedOrigin: createOriginChecker({ allowLanOrigins, allowedOrigins }),
    trustProxy: toBool(process.env.TRUST_PROXY, false),
    adminUsername: normalizeText(process.env.ADMIN_USERNAME, 'admin').toLowerCase(),
    adminPassword,
    hasConfiguredAdminPassword: !isPlaceholderPassword(adminPassword),
    adminFullName: normalizeText(process.env.ADMIN_FULL_NAME, 'Administrateur principal'),
    adminRole: normalizeText(process.env.ADMIN_ROLE, 'Superviseur'),
    defaultAgentUsername: normalizeText(process.env.DEFAULT_AGENT_USERNAME, 'user').toLowerCase(),
    defaultAgentPassword: normalizeText(process.env.DEFAULT_AGENT_PASSWORD, 'User12345!'),
    defaultAgentFullName: normalizeText(process.env.DEFAULT_AGENT_FULL_NAME, 'Utilisateur agent'),
    defaultAgentRole: normalizeText(process.env.DEFAULT_AGENT_ROLE, 'Agent terrain'),
    defaultAgentDevice: normalizeText(process.env.DEFAULT_AGENT_DEVICE, 'Terminal mobile'),
    forceBootstrapAgentSync: toBool(process.env.FORCE_BOOTSTRAP_AGENT_SYNC, true),
    sessionTtlMs: toInt(process.env.SESSION_TTL_HOURS, 8) * 60 * 60 * 1000,
    loginWindowMs: toInt(process.env.LOGIN_WINDOW_MINUTES, 15) * 60 * 1000,
    loginMaxFails: toInt(process.env.LOGIN_MAX_FAILS, 10),
    ipRateWindowMs: toInt(process.env.IP_RATE_WINDOW_SECONDS, 60) * 1000,
    ipRateMax: toInt(process.env.IP_RATE_MAX, 240),
    dbDriver,
    databaseUrl: normalizeText(process.env.DATABASE_URL),
    databaseSsl: toBool(process.env.DATABASE_SSL, false),
    databaseConnectRetries: toInt(process.env.DB_CONNECT_RETRIES, 12),
    databaseConnectRetryDelayMs: toInt(process.env.DB_CONNECT_RETRY_DELAY_MS, 2500),
    pgPoolMax: toInt(process.env.PG_POOL_MAX, 10),
    pgIdleTimeoutMs: toInt(process.env.PG_IDLE_TIMEOUT_MS, 10000),
    pgConnectionTimeoutMs: toInt(process.env.PG_CONNECTION_TIMEOUT_MS, 5000),
    forceBootstrapAdminSync: toBool(process.env.FORCE_BOOTSTRAP_ADMIN_SYNC, false),
    routingProvider: normalizeText(process.env.ROUTING_PROVIDER, normalizeText(process.env.ORS_API_KEY) ? 'ors' : (toBool(process.env.OSRM_ENABLED, false) ? 'osrm' : 'raw')).toLowerCase(),
    routingEnabled: normalizeText(process.env.ROUTING_PROVIDER, '') ? normalizeText(process.env.ROUTING_PROVIDER, '').toLowerCase() !== 'raw' : (normalizeText(process.env.ORS_API_KEY) ? true : toBool(process.env.OSRM_ENABLED, false)),
    routingBaseUrl: normalizeText(process.env.ROUTING_BASE_URL, normalizeText(process.env.ORS_API_KEY) ? 'https://api.openrouteservice.org' : 'http://127.0.0.1:5000'),
    orsApiKey: normalizeText(process.env.ORS_API_KEY),
    orsProfile: normalizeText(process.env.ORS_PROFILE, 'driving-car'),
    routingTimeoutMs: toInt(process.env.ROUTING_TIMEOUT_MS, 12000),
    osrmEnabled: toBool(process.env.OSRM_ENABLED, false),
    osrmUrl: normalizeText(process.env.OSRM_URL, 'http://127.0.0.1:5000'),
    osrmProfile: normalizeText(process.env.OSRM_PROFILE, 'driving'),
    osrmOverview: normalizeText(process.env.OSRM_OVERVIEW, 'full'),
    demoOsrmUrl: normalizeText(process.env.DEMO_OSRM_URL, 'https://router.project-osrm.org'),
    demoOsrmProfile: normalizeText(process.env.DEMO_OSRM_PROFILE, 'driving'),
    demoRoutingTimeoutMs: toInt(process.env.DEMO_ROUTING_TIMEOUT_MS, toInt(process.env.ROUTING_TIMEOUT_MS, 12000)),
    demoRequireRealRouter: toBool(process.env.DEMO_REQUIRE_REAL_ROUTER, true),
    demoAllowManualFallback: toBool(process.env.DEMO_ALLOW_MANUAL_FALLBACK, false),
    osrmRadiuses: normalizeText(process.env.OSRM_RADIUSES, '25;25;25;25;25;25;25;25;25;25'),
    osrmApproaches: normalizeText(process.env.OSRM_APPROACHES, 'curb;curb;curb;curb;curb;curb;curb;curb;curb;curb')
  };
}

module.exports = {
  createConfig,
  isAllowedNetworkHost,
  isPrivateIpv4,
  isPlaceholderPassword
};
