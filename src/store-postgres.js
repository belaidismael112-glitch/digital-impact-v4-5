const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const { nowIso } = require('./security');
const { defaultDb, normalizeDb, uid, cloneDb } = require('./store-common');

async function createPostgresStore({ config }) {
  if (!config.databaseUrl) {
    throw new Error('DATABASE_URL est requis quand DB_DRIVER=postgres.');
  }

  const pool = new Pool({
    connectionString: config.databaseUrl,
    ssl: config.databaseSsl ? { rejectUnauthorized: false } : undefined,
    max: config.pgPoolMax,
    idleTimeoutMillis: config.pgIdleTimeoutMs,
    connectionTimeoutMillis: config.pgConnectionTimeoutMs
  });

  await connectWithRetry(pool, {
    retries: config.databaseConnectRetries,
    delayMs: config.databaseConnectRetryDelayMs
  });
  await ensureSchema(pool, config.rootDir);

  let db = await loadDb(pool);
  let writeTimer = null;
  let pendingPersist = Promise.resolve();

  function prune() {
    if (db.history.length > 12000) db.history = db.history.slice(-12000);
    if (db.events.length > 2500) db.events = db.events.slice(-2500);
    if (db.messages.length > 8000) db.messages = db.messages.slice(-8000);
  }

  function persistSnapshot(snapshot) {
    pendingPersist = pendingPersist
      .then(() => saveDb(pool, snapshot))
      .catch((error) => {
        console.error('[DB:postgres] Echec persistance:', error.message);
      });
    return pendingPersist;
  }

  function scheduleWrite(delayMs = 600) {
    if (writeTimer) return;
    writeTimer = setTimeout(() => {
      writeTimer = null;
      persistSnapshot(cloneDb(db));
    }, delayMs);
    writeTimer.unref?.();
  }

  function writeNow() {
    if (writeTimer) {
      clearTimeout(writeTimer);
      writeTimer = null;
    }
    return persistSnapshot(cloneDb(db));
  }

  function pushEvent(type, message, meta = {}) {
    db.events.push({
      id: uid(8),
      type,
      message,
      meta,
      createdAt: nowIso()
    });
    prune();
    scheduleWrite();
  }

  function pruneExpiredSessions() {
    const now = Date.now();
    let changed = false;
    for (const token of Object.keys(db.sessions)) {
      const session = db.sessions[token];
      if (!session || !session.expiresAt || now > session.expiresAt) {
        delete db.sessions[token];
        changed = true;
      }
    }

    const sortedSessions = Object.entries(db.sessions)
      .sort(([, left], [, right]) => new Date(right.createdAt || 0) - new Date(left.createdAt || 0));

    if (sortedSessions.length > 500) {
      db.sessions = Object.fromEntries(sortedSessions.slice(0, 500));
      changed = true;
    }

    if (changed) scheduleWrite();
    return changed;
  }

  return {
    driver: 'postgres',
    get db() {
      return db;
    },
    set db(nextValue) {
      db = normalizeDb(nextValue);
    },
    writeDb: scheduleWrite,
    writeDbNow: writeNow,
    waitForPendingWrites: () => pendingPersist,
    pruneDb: prune,
    pruneExpiredSessions,
    pushEvent,
    async close() {
      if (writeTimer) {
        clearTimeout(writeTimer);
        writeTimer = null;
      }
      await writeNow();
      await pool.end();
    }
  };
}

async function connectWithRetry(pool, { retries = 12, delayMs = 2500 } = {}) {
  let lastError = null;
  for (let attempt = 1; attempt <= Math.max(1, retries); attempt += 1) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (error) {
      lastError = error;
      if (attempt >= retries) break;
      console.warn(`[DB:postgres] Attente base de donnees (${attempt}/${retries})...`);
      await sleep(delayMs);
    }
  }
  throw lastError || new Error('Connexion PostgreSQL impossible.');
}

async function ensureSchema(pool, rootDir) {
  const schemaFile = path.join(rootDir, 'db', 'schema.sql');
  const sql = fs.readFileSync(schemaFile, 'utf8');
  await pool.query(sql);
}

async function loadDb(pool) {
  const db = defaultDb();

  const [usersRes, sessionsRes, historyRes, eventsRes, messagesRes, settingsRes] = await Promise.all([
    pool.query('SELECT * FROM users ORDER BY created_at ASC'),
    pool.query('SELECT * FROM sessions'),
    pool.query('SELECT * FROM history ORDER BY captured_at ASC'),
    pool.query('SELECT * FROM events ORDER BY created_at ASC'),
    pool.query('SELECT * FROM messages ORDER BY created_at ASC'),
    pool.query('SELECT key, value FROM settings')
  ]);

  db.users = usersRes.rows.map((row) => ({
    id: row.id,
    fullName: row.full_name,
    username: row.username,
    passwordHash: row.password_hash,
    role: row.role,
    deviceLabel: row.device_label,
    isAdmin: row.is_admin,
    active: row.active,
    status: row.status,
    createdAt: toIso(row.created_at),
    lastSeenAt: toIso(row.last_seen_at),
    lastLoginAt: toIso(row.last_login_at),
    passwordChangedAt: toIso(row.password_changed_at),
    mustChangePassword: row.must_change_password,
    live: row.live || {
      lat: null,
      lng: null,
      accuracy: null,
      speed: null,
      heading: null,
      battery: null,
      source: 'gps',
      updatedAt: null
    }
  }));

  db.sessions = Object.fromEntries(sessionsRes.rows.map((row) => [row.token, {
    token: row.token,
    userId: row.user_id,
    createdAt: toIso(row.created_at),
    lastSeenAt: toIso(row.last_seen_at),
    expiresAt: Number(row.expires_at)
  }]));

  db.history = historyRes.rows.map((row) => ({
    id: row.id,
    userId: row.user_id,
    username: row.username,
    fullName: row.full_name,
    lat: maybeNumber(row.lat),
    lng: maybeNumber(row.lng),
    accuracy: maybeNumber(row.accuracy),
    speed: maybeNumber(row.speed),
    heading: maybeNumber(row.heading),
    battery: maybeNumber(row.battery),
    source: row.source,
    status: row.status,
    capturedAt: toIso(row.captured_at)
  }));

  db.events = eventsRes.rows.map((row) => ({
    id: row.id,
    type: row.type,
    message: row.message,
    meta: row.meta || {},
    createdAt: toIso(row.created_at)
  }));

  db.messages = messagesRes.rows.map((row) => ({
    id: row.id,
    fromUserId: row.from_user_id,
    toUserId: row.to_user_id,
    recipientType: row.recipient_type,
    body: row.body,
    kind: row.kind,
    severity: row.severity,
    createdAt: toIso(row.created_at),
    readAt: toIso(row.read_at)
  }));

  db.settings = { security: {} };
  for (const row of settingsRes.rows) {
    db.settings[row.key] = row.value;
  }

  return normalizeDb(db);
}

async function saveDb(pool, db) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('TRUNCATE TABLE messages, history, events, sessions, settings, users RESTART IDENTITY');

    for (const user of db.users) {
      await client.query(
        `INSERT INTO users (
          id, full_name, username, password_hash, role, device_label,
          is_admin, active, status, created_at, last_seen_at, last_login_at,
          password_changed_at, must_change_password, live
        ) VALUES (
          $1, $2, $3, $4, $5, $6,
          $7, $8, $9, $10, $11, $12,
          $13, $14, $15::jsonb
        )`,
        [
          user.id,
          user.fullName,
          user.username,
          user.passwordHash,
          user.role,
          user.deviceLabel,
          Boolean(user.isAdmin),
          Boolean(user.active),
          user.status,
          maybeDate(user.createdAt),
          maybeDate(user.lastSeenAt),
          maybeDate(user.lastLoginAt),
          maybeDate(user.passwordChangedAt),
          Boolean(user.mustChangePassword),
          JSON.stringify(user.live || {})
        ]
      );
    }

    for (const session of Object.values(db.sessions)) {
      await client.query(
        'INSERT INTO sessions (token, user_id, created_at, last_seen_at, expires_at) VALUES ($1, $2, $3, $4, $5)',
        [session.token, session.userId, maybeDate(session.createdAt), maybeDate(session.lastSeenAt), Number(session.expiresAt || 0)]
      );
    }

    for (const entry of db.history) {
      await client.query(
        `INSERT INTO history (
          id, user_id, username, full_name, lat, lng, accuracy, speed, heading, battery, source, status, captured_at
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13
        )`,
        [
          entry.id,
          entry.userId,
          entry.username,
          entry.fullName,
          maybeNumber(entry.lat),
          maybeNumber(entry.lng),
          maybeNumber(entry.accuracy),
          maybeNumber(entry.speed),
          maybeNumber(entry.heading),
          maybeNumber(entry.battery),
          entry.source,
          entry.status,
          maybeDate(entry.capturedAt)
        ]
      );
    }

    for (const event of db.events) {
      await client.query(
        'INSERT INTO events (id, type, message, meta, created_at) VALUES ($1, $2, $3, $4::jsonb, $5)',
        [event.id, event.type, event.message, JSON.stringify(event.meta || {}), maybeDate(event.createdAt)]
      );
    }

    for (const message of db.messages) {
      await client.query(
        `INSERT INTO messages (
          id, from_user_id, to_user_id, recipient_type, body, kind, severity, created_at, read_at
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9
        )`,
        [
          message.id,
          message.fromUserId,
          message.toUserId,
          message.recipientType,
          message.body,
          message.kind,
          message.severity,
          maybeDate(message.createdAt),
          maybeDate(message.readAt)
        ]
      );
    }

    for (const [key, value] of Object.entries(db.settings || {})) {
      await client.query('INSERT INTO settings (key, value) VALUES ($1, $2::jsonb)', [key, JSON.stringify(value || {})]);
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

function maybeDate(value) {
  return value ? new Date(value) : null;
}

function maybeNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function toIso(value) {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function sleep(delayMs) {
  return new Promise((resolve) => setTimeout(resolve, delayMs));
}

module.exports = {
  createPostgresStore
};
