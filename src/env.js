const fs = require('fs');
const path = require('path');

function loadEnvFile(rootDir) {
  const envFile = path.join(rootDir, '.env');
  if (!fs.existsSync(envFile)) return false;

  const lines = fs.readFileSync(envFile, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;

    const [, key, valuePart] = match;
    if (Object.prototype.hasOwnProperty.call(process.env, key)) continue;

    let value = valuePart.trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[key] = value.replace(/\\n/g, '\n');
  }

  return true;
}

module.exports = { loadEnvFile };
