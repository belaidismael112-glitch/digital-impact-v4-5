const crypto = require('crypto');

function defaultDb() {
  return {
    users: [],
    sessions: {},
    history: [],
    tripSessions: [],
    events: [],
    settings: { security: {} },
    messages: []
  };
}

function normalizeDb(parsed) {
  const base = defaultDb();
  return {
    users: Array.isArray(parsed?.users) ? parsed.users : base.users,
    sessions: parsed?.sessions && typeof parsed.sessions === 'object' ? parsed.sessions : base.sessions,
    history: Array.isArray(parsed?.history) ? parsed.history : base.history,
    tripSessions: Array.isArray(parsed?.tripSessions) ? parsed.tripSessions : base.tripSessions,
    events: Array.isArray(parsed?.events) ? parsed.events : base.events,
    settings: parsed?.settings && typeof parsed.settings === 'object'
      ? { security: parsed.settings.security && typeof parsed.settings.security === 'object' ? parsed.settings.security : {}, ...parsed.settings }
      : base.settings,
    messages: Array.isArray(parsed?.messages) ? parsed.messages : base.messages
  };
}

function uid(size = 8) {
  return crypto.randomBytes(size).toString('hex');
}

function cloneDb(db) {
  return JSON.parse(JSON.stringify(db));
}

module.exports = {
  defaultDb,
  normalizeDb,
  uid,
  cloneDb
};
