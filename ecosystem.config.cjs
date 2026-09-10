module.exports = {
  apps: [{
    name: 'wedding-reception',
    cwd: '/srv/wedding-guest-system/app',
    script: 'node_modules/next/dist/bin/next',
    args: 'start --hostname 127.0.0.1 --port 3000',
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
      PORT: '3000',
      DATA_DIR: '/srv/wedding-guest-system/data',
      BACKUP_DIR: '/srv/wedding-guest-system/backups'
    }
  }]
};
