import { createInterface } from 'node:readline/promises';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { hash } from 'bcryptjs';
import { JsonStore, DataError } from '../src/lib/data/store';
import { UserSchema } from '../src/lib/data/schemas';
import { buildDemoDatabase } from '../src/lib/data/example';

for (const filename of ['.env.local', '.env']) if (existsSync(filename)) process.loadEnvFile(filename);
const store = new JsonStore();
const system = { id: 'SYSTEM' };
async function question(prompt: string): Promise<string> {
  if (!process.stdin.isTTY) throw new Error('In non-interactive mode, supply ADMIN_USERNAME and ADMIN_PASSWORD environment variables.');
  const reader = createInterface({ input: process.stdin, output: process.stdout });
  try { return (await reader.question(prompt)).trim(); } finally { reader.close(); }
}
async function passwordPrompt(): Promise<string> {
  if (!process.stdin.isTTY) throw new Error('Supply ADMIN_PASSWORD in non-interactive mode.');
  process.stdout.write('Password (12+ characters, hidden): '); process.stdin.setRawMode(true); process.stdin.resume(); process.stdin.setEncoding('utf8');
  return new Promise((resolve, reject) => {
    let value = '';
    const cleanup = () => { process.stdin.off('data', onData); process.stdin.setRawMode(false); process.stdin.pause(); process.stdout.write('\n'); };
    const onData = (chunk: string) => {
      for (const character of chunk) {
        if (character === '\u0003') { cleanup(); reject(new Error('Cancelled.')); return; }
        if (character === '\r' || character === '\n') { cleanup(); resolve(value); return; }
        if (character === '\u007f' || character === '\b') value = value.slice(0, -1); else if (character >= ' ') value += character;
      }
    };
    process.stdin.on('data', onData);
  });
}
async function main() {
  const command = process.argv[2] ?? 'validate';
  if (command === 'init') { await store.initialize(); console.log(`Datastore initialized and validated: ${store.dataDir}`); return; }
  if (command === 'demo') {
    await store.initialize();
    const adminPassword = process.env.DEMO_ADMIN_PASSWORD ?? randomBytes(18).toString('base64url');
    const usherPassword = process.env.DEMO_USHER_PASSWORD ?? randomBytes(18).toString('base64url');
    if ([adminPassword, usherPassword].some(password => password.length < 12 || Buffer.byteLength(password, 'utf8') > 72)) throw new Error('Demo passwords must contain at least 12 characters and at most 72 UTF-8 bytes.');
    const timestamp = new Date().toISOString();
    const demo = buildDemoDatabase([
      { id: 'USR-ADMIN', username: 'admin', name: 'Amelia’s reception team', passwordHash: await hash(adminPassword, 12), role: 'admin', entrance: 'Main entrance', active: true, createdAt: timestamp, sessionVersion: 0 },
      { id: 'USR-USHER', username: 'usher', name: 'Grace Bennett', passwordHash: await hash(usherPassword, 12), role: 'usher', entrance: 'Garden entrance', active: true, createdAt: timestamp, sessionVersion: 0 },
    ]);
    await store.transact(system, 'DEMO_INITIALIZED', 'system', 'demo', db => {
      if (db.guests.length || db.tables.length || db.users.length || db.checkins.length) throw new DataError('NOT_EMPTY', 'Demo setup only runs on an empty installation; existing records were preserved.', 409);
      Object.assign(db, demo);
    }, { allowSystem: true });
    console.log('Fictional demo created: 60 invitations, 12 tables, example arrivals.');
    console.log(`Admin username: admin\nAdmin password: ${adminPassword}\nUsher username: usher\nUsher password: ${usherPassword}\nStore these credentials securely. Passwords are not saved in plaintext.`); return;
  }
  if (command === 'create-admin') {
    await store.initialize();
    const username = process.env.ADMIN_USERNAME ?? await question('Admin username: ');
    const name = process.env.ADMIN_NAME ?? username;
    const password = process.env.ADMIN_PASSWORD ?? await passwordPrompt();
    if (password.length < 12 || Buffer.byteLength(password, 'utf8') > 72) throw new Error('Use a password with at least 12 characters and at most 72 UTF-8 bytes.');
    const user = UserSchema.parse({ id: `USR-${randomUUID()}`, username, name, email: process.env.ADMIN_EMAIL, passwordHash: await hash(password, 12), role: 'admin', entrance: 'Main entrance', active: true, createdAt: new Date().toISOString(), sessionVersion: 0 });
    await store.transact(system, 'USER_CREATED', 'user', user.id, db => { db.users.push(user); }, { allowSystem: true });
    console.log(`Active administrator created: ${user.username}`); return;
  }
  if (command === 'validate') {
    const db = await store.read();
    const labels = { guests: 'guests.json', tables: 'tables.json', users: 'users.json', checkins: 'checkins.json', audit: 'audit-log.json' } as const;
    for (const [key, filename] of Object.entries(labels)) console.log(`${filename.padEnd(18)} OK     ${db[key as keyof typeof labels].length} records`);
    console.log('settings.json      OK\nCross-reference validation: OK'); return;
  }
  if (command === 'backup') { const result = await store.backup(system, 'cli'); console.log(`Backup completed and verified:\n${store.backupDir}/${result.id}/`); return; }
  if (command === 'restore') {
    const id = process.argv[3];
    if (!id) { const backups = await store.listBackups(); console.table(backups.map(({ id, createdAt, label }) => ({ id, createdAt, label }))); throw new Error('Usage: npm run restore -- <backup-id> [--recover-corrupt]'); }
    if (process.argv.includes('--recover-corrupt')) { const result = await store.recoverFromBackup(id); console.log(`Verified backup restored. Damaged source preserved at ${result.preservedAt}. All users must sign in again.`); }
    else { const result = await store.restore(system, id); console.log(`Backup restored. Pre-restore snapshot: ${result.preRestoreBackup.id}. All users must sign in again.`); }
    return;
  }
  throw new Error(`Unknown command: ${command}`);
}
main().catch(error => {
  console.error(error instanceof Error ? error.message : 'Datastore command failed.');
  if (error instanceof DataError && error.details) console.error(JSON.stringify(error.details, null, 2));
  process.exitCode = 1;
}).finally(() => store.close());
