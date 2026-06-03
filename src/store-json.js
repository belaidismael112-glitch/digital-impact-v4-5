const fs = require('fs');
const path = require('path');
const { nowIso } = require('./security');
const { defaultDb, normalizeDb, uid } = require('./store-common');

async function createJsonStore({ dbFile }) {
  fs.mkdirSync(path.dirname(dbFile), { recursive: true });

  let db = loadDb(dbFile);
  let writeTimer = null;

  function scheduleWrite(delayMs = 600) {
    if (writeTimer) return;
    writeTimer = setTimeout(() => {
      writeTimer = null;
      fs.writeFile(dbFile, JSON.stringify(db, null, 2), (error) => {
        if (error) console.error('[DB] Erreur ecriture:', error.message);
      });
    }, delayMs);
    writeTimer.unref?.();
  }

  function writeNow() {
    if (writeTimer) {
      clearTimeout(writeTimer);
      writeTimer = null;
    }
    fs.writeFileSync(dbFile, JSON.stringify(db, null, 2));
  }

  function prune() {
    if (db.history.length > 20000) db.history = db.history.slice(-20000);
    if (Array.isArray(db.tripSessions) && db.tripSessions.length > 2000) db.tripSessions = db.tripSessions.slice(-2000);
    if (db.events.length > 2500) db.events = db.events.slice(-2500);
    if (db.messages.length > 8000) db.messages = db.messages.slice(-8000);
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
    driver: 'json',
    get db() {
      return db;
    },
    set db(nextValue) {
      db = normalizeDb(nextValue);
    },
    writeDb: scheduleWrite,
    writeDbNow: writeNow,
    waitForPendingWrites: async () => {},
    pruneDb: prune,
    pruneExpiredSessions,
    pushEvent,
    async close() {
      if (writeTimer) {
        clearTimeout(writeTimer);
        writeTimer = null;
      }
      writeNow();
    }
  };
}

function loadDb(dbFile) {
  const fallback = defaultDb();
  if (!fs.existsSync(dbFile)) {
    fs.writeFileSync(dbFile, JSON.stringify(fallback, null, 2));
    return fallback;
  }

  try {
    return normalizeDb(JSON.parse(fs.readFileSync(dbFile, 'utf8')));
  } catch {
    fs.writeFileSync(dbFile, JSON.stringify(fallback, null, 2));
    return fallback;
  }
}

module.exports = {
  createJsonStore
};
