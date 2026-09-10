const { existsSync, readFileSync } = process.getBuiltinModule('node:fs');
const { join } = process.getBuiltinModule('node:path');
const { parseEnv } = process.getBuiltinModule('node:util');

function fileEnvironment(filename) {
  const target = join(__dirname, filename);
  return existsSync(target) ? parseEnv(readFileSync(target, 'utf8')) : {};
}

// Next needs PORT before its HTTP server starts. PM2 therefore resolves the
// shell first, then .env.local, then .env, instead of relying on Next's loader.
const configuredPort = process.env.PORT || fileEnvironment('.env.local').PORT || fileEnvironment('.env').PORT || '3000';
if (!/^\d+$/.test(configuredPort) || Number(configuredPort) < 1 || Number(configuredPort) > 65535) {
  throw new Error('PORT must be a whole number from 1 to 65535.');
}

module.exports = {
  apps: [{
    name: 'wedding-reception',
    cwd: '/srv/wedding-guest-system/app',
    script: 'node_modules/next/dist/bin/next',
    args: 'start --hostname 127.0.0.1',
    instances: 1,
    exec_mode: 'fork',
    autorestart: true,
    max_memory_restart: '1G',
    kill_timeout: 30000,
    listen_timeout: 30000,
    time: true,
    out_file: '/srv/wedding-guest-system/logs/app-out.log',
    error_file: '/srv/wedding-guest-system/logs/app-error.log',
    env: {
      NODE_ENV: 'production',
      NEXT_MANUAL_SIG_HANDLE: 'true',
      PORT: configuredPort,
      DATA_DIR: '/srv/wedding-guest-system/data',
      BACKUP_DIR: '/srv/wedding-guest-system/backups'
    }
  }]
};
