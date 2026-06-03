const { createJsonStore } = require('./store-json');
const { createPostgresStore } = require('./store-postgres');
const { defaultDb, normalizeDb } = require('./store-common');

async function createStore({ config, dbFile }) {
  if (config?.dbDriver === 'postgres') return createPostgresStore({ config });
  return createJsonStore({ dbFile: dbFile || config?.dbFile });
}

module.exports = {
  createStore,
  defaultDb,
  normalizeDb
};
