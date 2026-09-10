import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cacheDirectory, clearDirectory, clearPrivateData, clearUserData, getDeviceId, getOperations, readDirectory, removeOperation, saveOperation } from '../src/lib/offline/cache';
import { SettingsSchema } from '../src/lib/data/schemas';
import type { Bootstrap, PendingOperation } from '../src/lib/client-types';

const operation = (id: string, userId = 'USR-1', guestId = 'G-1'): PendingOperation => ({ clientOperationId: id, userId, guestId, partyCheckedIn: 1, expectedArrived: 0, deviceId: 'DEV-test', timestamp: new Date().toISOString(), status: 'pending' });
function directory(): Bootstrap {
  const timestamp = new Date().toISOString();
  const table = { id: 'T-1', number: 'VIP-1', name: 'Garden', capacity: 12, location: 'Terrace', notes: '', active: true };
  return { user: { id: 'USR-1', name: 'Fictional Usher', username: 'usher', role: 'usher', entrance: 'Garden', active: true },
    guests: [{ id: 'G-1', name: 'Fictional Guest', aliases: ['Example family'], phone: '***1234', tableId: 'T-1', partySize: 2, category: 'Family', vip: false, notes: 'Step-free path', active: true, createdAt: timestamp, updatedAt: timestamp, table, state: { arrived: 0, firstArrival: null, lastEvent: null } }],
    tables: [table], checkins: [], settings: SettingsSchema.parse({}), version: 'fixture-v1', syncedAt: timestamp, sessionExpiresAt: new Date(Date.now() + 60_000).toISOString() };
}
beforeEach(async () => { await clearPrivateData(); });
afterEach(() => { vi.useRealTimers(); });

describe('private offline guest cache', () => {
  it('caches the lookup directory without extra secrets or administrative fields', async () => {
    const data = directory(); Object.assign(data, { users: [{ passwordHash: 'secret' }], audit: ['private'], sessionSecret: 'never-cache' });
    Object.assign(data.user, { email: 'usher@example.test', passwordHash: 'secret', sessionVersion: 8, passwordReset: { hash: 'reset-secret' }, emailChange: { hash: 'change-secret' } }); Object.assign(data.settings, { sessionSecret: 'never-cache' });
    await cacheDirectory(data); const cached = await readDirectory();
    expect(cached?.guests[0].table.number).toBe('VIP-1'); expect(cached?.guests[0].aliases).toEqual(['Example family']);
    const serialized = JSON.stringify(cached); expect(serialized).not.toContain('passwordHash'); expect(serialized).not.toContain('sessionSecret'); expect(serialized).not.toContain('sessionVersion'); expect(serialized).not.toContain('audit');
    expect(cached?.user.email).toBe('usher@example.test'); expect(serialized).not.toContain('passwordReset'); expect(serialized).not.toContain('emailChange');
  });
  it('expires private lookup data while retaining unsynchronized operations', async () => {
    const data = directory(); await cacheDirectory(data); await saveOperation(operation('OP-expiry'));
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.now() + 120_000);
    expect(await readDirectory()).toBeUndefined(); expect(await getOperations('USR-1')).toHaveLength(1);
    await expect(cacheDirectory(data)).rejects.toThrow('active online session');
  });
  it('clears only lookup data on session expiry and all private data on explicit sign-out', async () => {
    await cacheDirectory(directory()); await saveOperation(operation('OP-1')); const deviceId = await getDeviceId();
    await clearDirectory(); expect(await readDirectory()).toBeUndefined(); expect(await getOperations('USR-1')).toHaveLength(1);
    await clearPrivateData(); expect(await getOperations('USR-1')).toEqual([]); expect(await getDeviceId()).toBe(deviceId);
  });
  it('creates a single random persistent device identity across concurrent calls', async () => {
    const ids = await Promise.all(Array.from({ length: 10 }, () => getDeviceId())); expect(new Set(ids).size).toBe(1); expect(ids[0]).toMatch(/^DEV-[a-f0-9-]{36}$/);
  });
  it('clears one signed-out account without discarding another account’s queued arrivals', async () => {
    const cached = directory(); cached.user.id = 'USR-2'; await cacheDirectory(cached);
    await saveOperation(operation('OP-user-one', 'USR-1')); await saveOperation(operation('OP-user-two', 'USR-2'));
    await clearUserData('USR-1'); expect(await getOperations('USR-1')).toEqual([]); expect(await getOperations('USR-2')).toHaveLength(1); expect((await readDirectory())?.user.id).toBe('USR-2');
    await clearUserData('USR-2'); expect(await readDirectory()).toBeUndefined(); expect(await getOperations('USR-2')).toEqual([]);
  });
  it('retains authorized usher attribution for offline arrival information', async () => {
    const cached = directory(); const event = { id: 'CHK-example', guestId: 'G-1', usherId: 'USR-1', usherName: 'Fictional Usher', event: 'CHECK_IN' as const, partyCheckedIn: 1, entrance: 'Garden', timestamp: new Date().toISOString(), clientOperationId: 'OP-example' };
    cached.checkins = [event]; cached.guests[0].state = { arrived: 1, firstArrival: event, lastEvent: event }; await cacheDirectory(cached);
    expect((await readDirectory())?.guests[0].state.lastEvent?.usherName).toBe('Fictional Usher');
  });
});

describe('durable offline check-in queue', () => {
  it('scopes pending operations to their original user and fails closed without one', async () => {
    await saveOperation(operation('OP-first', 'USR-1')); await saveOperation(operation('OP-second', 'USR-2'));
    expect(await getOperations()).toEqual([]); expect((await getOperations('USR-1')).map(item => item.clientOperationId)).toEqual(['OP-first']); expect((await getOperations('USR-2')).map(item => item.clientOperationId)).toEqual(['OP-second']);
  });
  it('atomically prevents two concurrent taps or tabs from queuing the same guest twice', async () => {
    const outcomes = await Promise.allSettled([saveOperation(operation('OP-1')), saveOperation(operation('OP-2'))]);
    expect(outcomes.filter(result => result.status === 'fulfilled')).toHaveLength(1); expect(await getOperations('USR-1')).toHaveLength(1);
  });
  it('preserves all different-guest operations under concurrent writes and sorts by arrival', async () => {
    const records = Array.from({ length: 30 }, (_, index) => ({ ...operation(`OP-${index}`, 'USR-1', `G-${index}`), timestamp: new Date(Date.now() + (30 - index) * 1000).toISOString() }));
    await Promise.all(records.map(saveOperation)); const stored = await getOperations('USR-1'); expect(stored).toHaveLength(30); expect(stored[0].clientOperationId).toBe('OP-29');
  });
  it('preserves conflicts and resolved history without permitting a resolved operation replay', async () => {
    const record = operation('OP-conflict'); await saveOperation(record);
    await saveOperation({ ...record, status: 'conflict', message: 'Another usher already checked in this guest.' });
    await saveOperation({ ...record, status: 'resolved', message: 'Reviewed with the help desk.' });
    expect((await getOperations('USR-1'))[0]).toMatchObject({ status: 'resolved', message: 'Reviewed with the help desk.' });
    await expect(saveOperation(record)).rejects.toThrow('cannot be queued again');
    await saveOperation(operation('OP-new')); expect(await getOperations('USR-1')).toHaveLength(2);
  });
  it('rejects idempotency-key reassignment and removes only an acknowledged operation', async () => {
    const record = operation('OP-1'); await saveOperation(record); await saveOperation(record);
    await expect(saveOperation({ ...record, userId: 'USR-other' })).rejects.toThrow('cannot be reassigned');
    await saveOperation(operation('OP-2', 'USR-1', 'G-2')); await removeOperation('OP-1'); expect((await getOperations('USR-1')).map(item => item.clientOperationId)).toEqual(['OP-2']);
  });
});
