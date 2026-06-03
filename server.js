const os = require('os');
const { createDigitalImpactApp } = require('./src/app');
const { isPrivateIpv4 } = require('./src/config');

let instance = null;

main().catch((error) => {
  console.error('\n❌ Demarrage impossible');
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});

async function main() {
  instance = await createDigitalImpactApp({ rootDir: __dirname });
  const { server, config, startup } = instance;

  server.listen(config.port, config.host, () => {
    const accessUrls = getAccessUrls(config.host, config.port);

    console.log(`\n✅ ${config.appName} - demarrage reussi`);
    console.log(`   Acces local : ${accessUrls.local}`);
    if (accessUrls.lan.length) {
      accessUrls.lan.forEach((url) => console.log(`   Acces LAN   : ${url}`));
    }
    if (config.allowedOrigins.length) {
      console.log(`   Origines    : ${config.allowedOrigins.join(', ')}`);
    }
    console.log(`   Sessions    : expiration ${Math.round(config.sessionTtlMs / 3600000)}h | Protection login : ${config.loginMaxFails} echecs / ${Math.round(config.loginWindowMs / 60000)} min`);
    console.log(`   Stockage    : ${config.dbDriver === 'postgres' ? 'PostgreSQL' : config.dbFile}`);

    if (startup.generatedAdminPassword) {
      console.log('');
      console.log('⚠️  INITIALISATION SECURISEE');
      console.log(`   Compte admin temporaire : ${startup.bootstrapAdminUsername}`);
      console.log(`   Mot de passe temporaire : ${startup.generatedAdminPassword}`);
      console.log('   Changez ce mot de passe immediatement apres la premiere connexion.');
    } else {
      console.log(`   Compte admin bootstrap : ${startup.bootstrapAdminUsername}`);
    }

    console.log('');
  });
}

async function shutdown(signal) {
  console.log(`\n⏹ Arret demande (${signal})...`);
  try {
    if (instance) await instance.close();
  } finally {
    process.exit(0);
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

function getAccessUrls(host, port) {
  const local = `http://127.0.0.1:${port}`;
  const lan = [];
  if (host === '127.0.0.1' || host === 'localhost') {
    return { local, lan };
  }

  const interfaces = os.networkInterfaces();
  Object.values(interfaces).forEach((entries) => {
    (entries || []).forEach((entry) => {
      if (!entry || entry.internal || entry.family !== 'IPv4') return;
      if (!isPrivateIpv4(entry.address)) return;
      lan.push(`http://${entry.address}:${port}`);
    });
  });

  return { local, lan: [...new Set(lan)] };
}
