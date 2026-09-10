import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { JsonStore, atomicWriteJson } from '../src/lib/data/store';
import { DatabaseSchema, GuestSchema, TableSchema, UserSchema, CheckInSchema, getGuestState, getGuestStates, type Actor, type Database } from '../src/lib/data/schemas';

const timestamp = '2026-12-19T12:00:00.000Z';
const hash = `$2b$12$${'.'.repeat(53)}`;
const admin: Actor = { id: 'USR-admin', role: 'admin' };
const usher: Actor = { id: 'USR-usher', role: 'usher' };
let directory: string;
let store: JsonStore;
async function operation(guestId = 'G-1', count = 1, expectedArrived?: number) { return store.checkIn(usher, { guestId, partyCheckedIn: count, clientOperationId: randomUUID(), ...(expectedArrived === undefined ? {} : { expectedArrived }) }); }

beforeEach(async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'wedding-store-test-'));
  store = new JsonStore({ dataDir: path.join(directory, 'data'), backupDir: path.join(directory, 'backups') });
  await store.initialize();
  await store.transact({ id: 'SYSTEM' }, 'TEST_SETUP', 'system', 'test', db => {
    db.users = [
      { id: 'USR-admin', username: 'admin', name: 'Admin', passwordHash: hash, role: 'admin', entrance: 'Main', active: true, createdAt: timestamp, sessionVersion: 0 },
      { id: 'USR-usher', username: 'usher', name: 'Usher', passwordHash: hash, role: 'usher', entrance: 'Garden', active: true, createdAt: timestamp, sessionVersion: 0 },
      { id: 'USR-other', username: 'other', name: 'Other usher', passwordHash: hash, role: 'usher', entrance: 'Main', active: true, createdAt: timestamp, sessionVersion: 0 },
    ];
    db.tables = [{ id: 'T-1', number: 'Head Table', name: 'Garden', capacity: 40, location: 'Terrace', notes: '', active: true }];
    db.guests = Array.from({ length: 20 }, (_, index) => ({ id: `G-${index + 1}`, name: `Fictional Guest ${index + 1}`, aliases: ['Family'], phone: '', tableId: 'T-1', partySize: 1, category: 'Friends', vip: false, notes: '', active: true, createdAt: timestamp, updatedAt: timestamp }));
  }, { allowSystem: true });
});
afterEach(async () => {
  vi.restoreAllMocks(); await store.close();
  if (path.dirname(path.resolve(directory)) !== path.resolve(os.tmpdir()) || !path.basename(directory).startsWith('wedding-store-test-')) throw new Error('Refusing cleanup outside the test directory.');
  await fs.rm(directory, { recursive: true, force: true });
});

describe('strict schemas and cross references', () => {
  it('validates guests, string table labels, hashed users, and event structure', async () => {
    const db = await store.read();
    expect(GuestSchema.safeParse({ ...db.guests[0], partySize: 0 }).success).toBe(false);
    expect(GuestSchema.safeParse({ ...db.guests[0], id: '../escape' }).success).toBe(false);
    expect(GuestSchema.safeParse({ ...db.guests[0], unknown: true }).success).toBe(false);
    expect(TableSchema.safeParse({ ...db.tables[0], number: 12 }).success).toBe(false);
    expect(UserSchema.safeParse({ ...db.users[0], passwordHash: 'plaintext' }).success).toBe(false);
    expect(CheckInSchema.safeParse({ id: 'CHK-1', guestId: 'G-1', usherId: 'USR-usher', event: 'CHECK_IN_REVERSED', partyCheckedIn: 1, entrance: 'Main', timestamp, clientOperationId: 'OP-1' }).success).toBe(false);
  });
  it('rejects duplicate IDs/usernames, unknown tables, and dangling actors', async () => {
    const original = await store.read();
    const edits: ((db: Database) => void)[] = [db => { db.guests.push(db.guests[0]); }, db => { db.users[1].username = 'ADMIN'; }, db => { db.guests[0].tableId = 'missing'; }, db => { db.checkins.push({ id: 'CHK-1', guestId: 'G-1', usherId: 'missing', event: 'CHECK_IN', partyCheckedIn: 1, entrance: 'Main', timestamp, clientOperationId: 'OP-1' }); }];
    for (const edit of edits) { const db = structuredClone(original); edit(db); expect(DatabaseSchema.safeParse(db).success).toBe(false); }
  });
});

describe('concurrent event transactions', () => {
  it('preserves every simultaneous check-in and its audit evidence', async () => {
    await Promise.all(Array.from({ length: 20 }, (_, index) => operation(`G-${index + 1}`)));
    const db = await store.read(); expect(db.checkins).toHaveLength(20); expect(db.audit.filter(item => item.action === 'GUEST_CHECKED_IN')).toHaveLength(20);
    expect(new Set(db.checkins.map(event => event.id)).size).toBe(20);
  });
  it('allows exactly one of two simultaneous same-guest arrivals', async () => {
    const results = await Promise.allSettled([operation(), operation()]);
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    const failed = results.find(result => result.status === 'rejected'); expect(failed?.status === 'rejected' && failed.reason.code).toBe('ALREADY_CHECKED_IN');
    expect((await store.read()).checkins).toHaveLength(1);
  });
  it('coordinates separate store objects through the filesystem lock', async () => {
    const other = new JsonStore({ dataDir: store.dataDir, backupDir: store.backupDir });
    try {
      await Promise.all([operation('G-1'), other.checkIn(usher, { guestId: 'G-2', partyCheckedIn: 1, clientOperationId: randomUUID() })]);
      expect((await store.read()).checkins).toHaveLength(2);
    } finally { await other.close(); }
  });
  it('returns an accepted operation for duplicate offline retries', async () => {
    const input = { guestId: 'G-1', partyCheckedIn: 1, clientOperationId: randomUUID(), expectedArrived: 0 };
    const first = await store.checkIn(usher, input); const retry = await store.checkIn(usher, input);
    expect(retry.idempotent).toBe(true); expect(retry.event.id).toBe(first.event.id); expect(retry.state.arrived).toBe(1);
    expect((await store.read()).checkins).toHaveLength(1);
    await expect(store.checkIn(usher, { ...input, guestId: 'G-2' })).rejects.toMatchObject({ code: 'OPERATION_MISMATCH' });
  });
  it('allows partial parties with fresh counts and rejects stale-device additions', async () => {
    await store.transact(admin, 'GUEST_EDITED', 'guest', 'G-1', db => { db.guests[0].partySize = 4; });
    expect((await operation('G-1', 2, 0)).state.arrived).toBe(2);
    await expect(operation('G-1', 1, 0)).rejects.toMatchObject({ code: 'CHECKIN_CONFLICT' });
    await expect(operation('G-1', 3, 2)).rejects.toMatchObject({ code: 'PARTY_LIMIT' });
    expect((await operation('G-1', 1, 2)).state.arrived).toBe(3);
    expect((await operation('G-1', 1, 3)).state.arrived).toBe(4);
  });
  it('enforces partial-party and explicit admin override settings', async () => {
    await store.transact(admin, 'SETTINGS_CHANGED', 'settings', 'event', db => { db.guests[0].partySize = 4; db.settings.allowPartialPartyCheckIn = false; });
    await expect(operation('G-1', 2, 0)).rejects.toMatchObject({ code: 'PARTIAL_DISABLED' });
    await expect(store.checkIn(admin, { guestId: 'G-1', partyCheckedIn: 5, clientOperationId: randomUUID(), override: true })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await store.transact(admin, 'SETTINGS_CHANGED', 'settings', 'event', db => { db.settings.allowAdminOverCapacity = true; });
    expect((await store.checkIn(admin, { guestId: 'G-1', partyCheckedIn: 5, clientOperationId: randomUUID(), override: true })).state.arrived).toBe(5);
  });
  it('retains history on reversal and allows a subsequent new arrival', async () => {
    const arrival = await operation();
    await expect(store.reverse(usher, arrival.event.id, 'Wrong guest')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(store.reverse(admin, arrival.event.id, '')).rejects.toMatchObject({ code: 'REASON_REQUIRED' });
    const reverse = await store.reverse(admin, arrival.event.id, 'Wrong guest'); expect(reverse.state.arrived).toBe(0);
    expect((await store.reverse(admin, arrival.event.id, 'Retry')).idempotent).toBe(true);
    const next = await operation(); const db = await store.read(); expect(db.checkins).toHaveLength(3); expect(getGuestState(db.checkins, 'G-1').firstArrival?.id).toBe(next.event.id);
  });
  it('derives a whole directory accurately from mixed arrivals and reversals', async () => {
    const first = await operation('G-1'); await operation('G-2'); await store.reverse(admin, first.event.id, 'Wrong invitation');
    const states = getGuestStates((await store.read()).checkins);
    expect(states.get('G-1')).toMatchObject({ arrived: 0, firstArrival: null, lastEvent: { event: 'CHECK_IN_REVERSED' } });
    expect(states.get('G-2')).toMatchObject({ arrived: 1, firstArrival: { event: 'CHECK_IN' }, lastEvent: { event: 'CHECK_IN' } }); expect(states.has('G-3')).toBe(false);
  });
  it('checks current activity, role, and session version under the lock', async () => {
    await expect(store.transact({ ...usher, role: 'admin' }, 'GUEST_EDITED', 'guest', 'G-1', () => null)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await store.transact(admin, 'PASSWORD_RESET', 'user', usher.id, db => { db.users[1].sessionVersion = 1; });
    await expect(store.checkIn({ ...usher, sessionVersion: 0 }, { guestId: 'G-1', partyCheckedIn: 1, clientOperationId: randomUUID() })).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });
    await store.transact(admin, 'USER_DEACTIVATED', 'user', usher.id, db => { db.users[1].active = false; });
    await expect(operation()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });
  it('rejects a queued arrival when another tab switched the authenticated account', async () => {
    await expect(store.checkIn(admin, { guestId: 'G-1', partyCheckedIn: 1, clientOperationId: randomUUID(), expectedUserId: usher.id })).rejects.toMatchObject({ code: 'SESSION_CHANGED', status: 401 });
    expect((await store.read()).checkins).toHaveLength(0);
    const result = await store.checkIn(usher, { guestId: 'G-1', partyCheckedIn: 1, clientOperationId: randomUUID(), expectedUserId: usher.id }); expect(result.event.usherId).toBe(usher.id);
  });
  it('protects the last active admin and sanitizes audit metadata', async () => {
    await expect(store.transact(admin, 'USER_EDITED', 'user', admin.id, db => { db.users[0].active = false; })).rejects.toMatchObject({ code: 'LAST_ADMIN' });
    await store.transact(admin, 'GUEST_EDITED', 'guest', 'G-1', () => null, { metadata: { note: 'safe', password: 'never', nested: { sessionToken: 'never', count: 2 } } });
    const db = await store.read(); expect(db.users[0].active).toBe(true); expect(db.audit.at(-1)?.metadata).toEqual({ note: 'safe', nested: { count: 2 } });
  });
});

describe('atomic persistence and recovery', () => {
  it('atomically replaces complete JSON and cleans temporary files', async () => {
    const filename = path.join(directory, 'atomic.json'); await atomicWriteJson(filename, { version: 1 }); await atomicWriteJson(filename, { version: 2, text: 'complete' });
    expect(JSON.parse(await fs.readFile(filename, 'utf8'))).toEqual({ version: 2, text: 'complete' }); expect((await fs.readdir(directory)).filter(name => name.endsWith('.tmp'))).toHaveLength(0);
  });
  it('preserves malformed and schema-invalid source files', async () => {
    const filename = path.join(store.dataDir, 'guests.json'); await fs.writeFile(filename, '{broken');
    await expect(store.read()).rejects.toMatchObject({ code: 'DATA_INVALID' }); await expect(store.initialize()).rejects.toMatchObject({ code: 'DATA_INVALID' });
    expect(await fs.readFile(filename, 'utf8')).toBe('{broken');
  });
  it('refuses to silently reinitialize an established datastore with all six files missing', async () => {
    for (const file of ['guests.json', 'tables.json', 'users.json', 'checkins.json', 'audit-log.json', 'settings.json']) await fs.unlink(path.join(store.dataDir, file));
    await expect(store.initialize()).rejects.toMatchObject({ code: 'DATA_INVALID' });
    await expect(fs.access(path.join(store.dataDir, 'guests.json'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('replays a validated write-ahead journal after an interrupted multi-file commit', async () => {
    const db = await store.read(); db.guests[0].notes = 'Recovered transaction'; db.settings.datasetVersion += 1;
    await fs.writeFile(path.join(store.dataDir, 'journal', 'pending.json'), JSON.stringify({ version: 1, id: 'TX-recovery', createdAt: new Date().toISOString(), data: db }));
    await fs.writeFile(path.join(store.dataDir, 'guests.json'), '{interrupted');
    const recovered = await store.read(); expect(recovered.guests[0].notes).toBe('Recovered transaction'); expect(recovered.settings.datasetVersion).toBe(db.settings.datasetVersion);
    await expect(fs.access(path.join(store.dataDir, 'journal', 'pending.json'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('recovers an actual mid-commit write failure with matching check-in and audit data', async () => {
    const input = { guestId: 'G-1', partyCheckedIn: 1, clientOperationId: randomUUID() };
    const originalRename = fs.rename.bind(fs); let failed = false;
    const rename = vi.spyOn(fs, 'rename').mockImplementation(async (source, destination) => {
      if (!failed && String(destination) === path.join(store.dataDir, 'checkins.json')) { failed = true; throw new Error('Simulated process interruption'); }
      return originalRename(source, destination);
    });
    await expect(store.checkIn(usher, input)).rejects.toThrow('Simulated process interruption'); rename.mockRestore();
    const retry = await store.checkIn(usher, input); const db = await store.read();
    expect(retry.idempotent).toBe(true); expect(db.checkins).toHaveLength(1); expect(db.audit.filter(entry => entry.action === 'GUEST_CHECKED_IN')).toHaveLength(1);
  });
  it('never replays an invalid journal or overwrites preserved original records', async () => {
    const before = await fs.readFile(path.join(store.dataDir, 'guests.json'), 'utf8'); const db = await store.read(); db.guests[0].tableId = 'missing';
    await fs.writeFile(path.join(store.dataDir, 'journal', 'pending.json'), JSON.stringify({ version: 1, id: 'TX-invalid', createdAt: new Date().toISOString(), data: db }));
    await expect(store.read()).rejects.toMatchObject({ code: 'JOURNAL_INVALID' }); expect(await fs.readFile(path.join(store.dataDir, 'guests.json'), 'utf8')).toBe(before);
  });
  it('keeps the original snapshot when validation rejects a mutation', async () => {
    const before = await store.read();
    await expect(store.transact(admin, 'GUEST_EDITED', 'guest', 'G-1', db => { db.guests[0].tableId = 'missing'; })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(await store.read()).toEqual(before);
  });
});

describe('verified backups and restores', () => {
  it('creates verified snapshots and applies retention', async () => {
    await store.transact(admin, 'SETTINGS_CHANGED', 'settings', 'event', db => { db.settings.backupRetentionCount = 2; });
    for (let index = 0; index < 3; index += 1) await store.backup(admin, `snapshot-${index}`);
    const backups = await store.listBackups(); expect(backups).toHaveLength(2); expect(backups[0].sizeBytes).toBeGreaterThan(0);
    expect((await store.readBackup(backups[0].id)).guests).toHaveLength(20);
  });
  it('creates a mandatory pre-restore snapshot and invalidates sessions', async () => {
    const snapshot = await store.backup(admin); await operation(); await store.transact(admin, 'PASSWORD_RESET', 'user', usher.id, db => { db.users[1].sessionVersion = 9; });
    const restored = await store.restore(admin, snapshot.id); const db = await store.read();
    expect(db.checkins).toHaveLength(0); expect(db.users[1].sessionVersion).toBe(10); expect(db.audit.at(-1)?.action).toBe('BACKUP_RESTORED');
    expect((await store.readBackup(restored.preRestoreBackup.id)).checkins).toHaveLength(1);
  });
  it('refuses invalid backup contents and path traversal without mutating data', async () => {
    await expect(store.readBackup('../outside')).rejects.toMatchObject({ code: 'INVALID_BACKUP' });
    const backup = await store.backup(admin); const before = await store.read();
    await fs.writeFile(path.join(store.backupDir, backup.id, 'guests.json'), '[{}]');
    await expect(store.restore(admin, backup.id)).rejects.toMatchObject({ code: 'DATA_INVALID' }); expect(await store.read()).toEqual(before);
  });
  it('does not apply a destructive transaction if its mandatory backup fails', async () => {
    const before = await store.read(); await fs.writeFile(store.backupDir, 'A file blocks the backup directory');
    await expect(store.transact(admin, 'BULK_IMPORT', 'guest', 'import', db => { db.guests[0].notes = 'Must not persist'; }, { backup: true })).rejects.toMatchObject({ code: 'BACKUP_FAILED' });
    expect(await store.read()).toEqual(before);
  });
  it('recovers corrupted data explicitly while preserving every damaged source file', async () => {
    const backup = await store.backup(admin); await fs.writeFile(path.join(store.dataDir, 'guests.json'), '{corrupt-source');
    await expect(store.restore(admin, backup.id)).rejects.toMatchObject({ code: 'DATA_INVALID' });
    const result = await store.recoverFromBackup(backup.id); expect(await fs.readFile(path.join(result.preservedAt, 'guests.json'), 'utf8')).toBe('{corrupt-source');
    expect((await store.read()).guests).toHaveLength(20); expect((await store.read()).audit.at(-1)?.action).toBe('CORRUPT_DATA_RECOVERED');
  });
  it('reports a verified event readiness check', async () => {
    const health = await store.health(); expect(health).toMatchObject({ valid: true, guests: 20, expectedAttendees: 20, activeUsers: 3, activeAdmins: 1, unassignedGuests: 0, overCapacityTables: 0, writeTest: true });
  });
});
