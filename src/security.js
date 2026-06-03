const crypto = require('crypto');

function nowIso() {
  return new Date().toISOString();
}

function normalizeRemoteIp(rawValue) {
  return String(rawValue || '')
    .trim()
    .replace(/^::ffff:/, '')
    .replace(/^\[/, '')
    .replace(/\]$/, '');
}

function isTrustedLocalIp(ip) {
  const normalized = normalizeRemoteIp(ip);
  return /^(127\.|10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|169\.254\.|::1$|localhost$)/.test(normalized);
}

function helmetMiddleware() {
  return (_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-XSS-Protection', '0');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Download-Options', 'noopen');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Origin-Agent-Cluster', '?1');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), payment=(), geolocation=(self)');
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "base-uri 'self'",
        "object-src 'none'",
        "form-action 'self'",
        "script-src 'self' https://unpkg.com",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://unpkg.com",
        "font-src 'self' https://fonts.gstatic.com",
        "img-src 'self' data: https://*.tile.openstreetmap.org",
        "connect-src 'self' ws: wss:",
        "frame-ancestors 'none'"
      ].join('; ')
    );
    next();
  };
}

function createIpDosGuard({ windowMs = 60_000, max = 240 } = {}) {
  const store = new Map();
  const cleaner = setInterval(() => {
    const now = Date.now();
    for (const [ip, entry] of store.entries()) {
      if (now > entry.resetAt) store.delete(ip);
    }
  }, windowMs);
  cleaner.unref?.();

  const guard = (req, res, next) => {
    const ip = normalizeRemoteIp(req.ip || req.connection?.remoteAddress || '');
    if (!ip || isTrustedLocalIp(ip)) return next();

    const now = Date.now();
    const entry = store.get(ip) || { count: 0, resetAt: now + windowMs };
    if (now > entry.resetAt) {
      entry.count = 0;
      entry.resetAt = now + windowMs;
    }

    entry.count += 1;
    store.set(ip, entry);

    if (entry.count > max) {
      return res.status(429).json({ ok: false, message: 'Trop de requêtes. Veuillez patienter.' });
    }
    return next();
  };

  guard.close = () => clearInterval(cleaner);
  return guard;
}

function createLoginGuard({ windowMs = 15 * 60_000, maxFails = 10, maxEntries = 1000 } = {}) {
  const store = new Map();

  const cleaner = setInterval(() => {
    const now = Date.now();
    for (const [username, entry] of store.entries()) {
      if (now > entry.resetAt) store.delete(username);
    }
  }, Math.max(60_000, Math.floor(windowMs / 2)));
  cleaner.unref?.();

  function trimStore() {
    if (store.size <= maxEntries) return;
    const sorted = [...store.entries()].sort((a, b) => a[1].resetAt - b[1].resetAt);
    for (const [key] of sorted.slice(0, store.size - maxEntries)) {
      store.delete(key);
    }
  }

  return {
    check(username) {
      const key = String(username || '').trim();
      const now = Date.now();
      const entry = store.get(key);
      if (!entry || now > entry.resetAt) return { blocked: false };
      if (entry.fails >= maxFails) {
        return {
          blocked: true,
          waitMin: Math.max(1, Math.ceil((entry.resetAt - now) / 60_000))
        };
      }
      return {
        blocked: false,
        failsLeft: Math.max(0, maxFails - entry.fails)
      };
    },
    recordFail(username) {
      const key = String(username || '').trim();
      const now = Date.now();
      const entry = store.get(key) || { fails: 0, resetAt: now + windowMs };
      if (now > entry.resetAt) {
        entry.fails = 0;
        entry.resetAt = now + windowMs;
      }
      entry.fails += 1;
      store.set(key, entry);
      trimStore();
      return entry;
    },
    reset(username) {
      store.delete(String(username || '').trim());
    },
    close() {
      clearInterval(cleaner);
    }
  };
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password || ''), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, storedHash) {
  const [salt, original] = String(storedHash || '').split(':');
  if (!salt || !original) return false;
  try {
    const hash = crypto.scryptSync(String(password || ''), salt, 64).toString('hex');
    if (hash.length !== original.length) return false;
    return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(original, 'hex'));
  } catch {
    return false;
  }
}

function analyzePassword(password) {
  const text = String(password || '');
  const categories = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].reduce((count, regex) => count + Number(regex.test(text)), 0);
  return {
    length: text.length,
    categories,
    hasLower: /[a-z]/.test(text),
    hasUpper: /[A-Z]/.test(text),
    hasDigit: /\d/.test(text),
    hasSpecial: /[^A-Za-z0-9]/.test(text)
  };
}

function validatePassword(password, { isAdmin = false } = {}) {
  const details = analyzePassword(password);
  const minLength = isAdmin ? 10 : 8;
  if (details.length < minLength) {
    return `Le mot de passe doit contenir au moins ${minLength} caractères.`;
  }
  if (isAdmin && details.categories < 3) {
    return 'Le mot de passe superviseur doit contenir au moins trois types de caractères (minuscule, majuscule, chiffre, symbole).';
  }
  return null;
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

module.exports = {
  nowIso,
  helmetMiddleware,
  createIpDosGuard,
  createLoginGuard,
  hashPassword,
  verifyPassword,
  validatePassword,
  generateStrongPassword,
  normalizeRemoteIp,
  isTrustedLocalIp
};
