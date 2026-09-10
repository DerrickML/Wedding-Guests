import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Bootstrap, PendingOperation } from '@/lib/client-types';

interface ReceptionDB extends DBSchema {
  directory: { key: string; value: Bootstrap };
  operations: { key: string; value: PendingOperation; indexes: { 'by-user': string; 'by-user-guest': [string, string] } };
  device: { key: string; value: string };
}
let connection: Promise<IDBPDatabase<ReceptionDB>> | undefined;
const db = () => {
  if (connection) return connection;
  connection = openDB<ReceptionDB>('ever-after-reception', 2, {
    upgrade(database, oldVersion, _newVersion, transaction) {
      if (oldVersion < 1) { database.createObjectStore('directory'); database.createObjectStore('operations', { keyPath: 'clientOperationId' }); database.createObjectStore('device'); }
      if (oldVersion < 2) { const operations = transaction.objectStore('operations'); operations.createIndex('by-user', 'userId'); operations.createIndex('by-user-guest', ['userId', 'guestId']); }
    },
    blocking() { const current = connection; connection = undefined; void current?.then(database => database.close()); },
    terminated() { connection = undefined; },
  }).catch(error => { connection = undefined; throw error; });
  return connection;
};
function pick<T, K extends keyof T>(value: T, keys: readonly K[]): Pick<T, K> { return Object.fromEntries(keys.map(key => [key, value[key]])) as Pick<T, K>; }
/** Explicit field allowlists keep unexpected API metadata and authentication secrets off disk. */
function sanitizedDirectory(data: Bootstrap): Bootstrap {
  const table = (value: Bootstrap['tables'][number]) => pick(value, ['id', 'number', 'name', 'capacity', 'location', 'notes', 'active']);
  const event = (value: Bootstrap['checkins'][number] | null) => value ? pick(value, ['id', 'guestId', 'usherId', 'usherName', 'event', 'partyCheckedIn', 'entrance', 'timestamp', 'clientOperationId', 'reversesEventId', 'reason', 'tableId', 'tableNumber', 'override']) : null;
  return {
    user: pick(data.user, ['id', 'name', 'username', 'role', 'entrance', 'active', 'email']),
    guests: data.guests.map(guest => ({ ...pick(guest, ['id', 'name', 'aliases', 'phone', 'tableId', 'partySize', 'category', 'vip', 'notes', 'active', 'createdAt', 'updatedAt']), table: table(guest.table), state: { arrived: guest.state.arrived, firstArrival: event(guest.state.firstArrival), lastEvent: event(guest.state.lastEvent) } })),
    tables: data.tables.map(table), checkins: data.checkins.map(value => event(value)!),
    settings: pick(data.settings, ['eventName', 'coupleNames', 'monogram', 'accentColor', 'welcomeMessage', 'eventDate', 'timezone', 'allowPartialPartyCheckIn', 'allowUsherCheckInReversal', 'requireReversalReason', 'allowAdminOverCapacity', 'showPhoneToUshers', 'showNotes', 'backupIntervalMinutes', 'backupRetentionCount', 'datasetVersion']),
    version: data.version, syncedAt: data.syncedAt, sessionExpiresAt: data.sessionExpiresAt,
  };
}
export async function cacheDirectory(data: Bootstrap) {
  if (!data.user?.active || !Number.isFinite(Date.parse(data.sessionExpiresAt)) || Date.parse(data.sessionExpiresAt) <= Date.now()) throw new Error('An active online session is required to prepare offline search.');
  await (await db()).put('directory', sanitizedDirectory(data), 'current');
}
export async function readDirectory() {
  const database = await db(); const tx = database.transaction('directory', 'readwrite');
  const cached = await tx.store.get('current');
  if (cached && (!cached.user?.active || !Number.isFinite(Date.parse(cached.sessionExpiresAt)) || Date.parse(cached.sessionExpiresAt) <= Date.now())) {
    await tx.store.clear(); await tx.done; return undefined;
  }
  await tx.done; return cached;
}
export async function getDeviceId() {
  const database = await db();
  const tx = database.transaction('device', 'readwrite');
  let id = await tx.store.get('id');
  if (!id) { id = `DEV-${crypto.randomUUID()}`; await tx.store.put(id, 'id'); }
  await tx.done;
  return id;
}
export async function saveOperation(operation: PendingOperation) {
  if (!operation.userId || !operation.guestId || !operation.clientOperationId || !Number.isInteger(operation.partyCheckedIn) || operation.partyCheckedIn < 1 || !Number.isInteger(operation.expectedArrived) || operation.expectedArrived < 0 || !['pending', 'conflict', 'resolved'].includes(operation.status)) throw new Error('Invalid pending check-in.');
  const database = await db(); const tx = database.transaction('operations', 'readwrite');
  const stored = await tx.store.get(operation.clientOperationId);
  const immutable = ['userId', 'guestId', 'partyCheckedIn', 'expectedArrived', 'deviceId', 'timestamp'] as const;
  if (stored && immutable.some(key => stored[key] !== operation[key])) { await tx.done; throw new Error('A saved operation cannot be reassigned.'); }
  if (stored?.status === 'resolved' && operation.status !== 'resolved') { await tx.done; throw new Error('A resolved operation cannot be queued again.'); }
  if (operation.status === 'pending') {
    if (stored && stored.status !== 'pending') { await tx.done; throw new Error('A resolved operation cannot be queued again.'); }
    const others = await tx.store.index('by-user-guest').getAll([operation.userId, operation.guestId]);
    if (others.some(other => other.status === 'pending' && other.clientOperationId !== operation.clientOperationId)) { await tx.done; throw new Error('This guest already has a check-in waiting to sync.'); }
  }
  const safe = pick(operation, ['clientOperationId', 'guestId', 'partyCheckedIn', 'deviceId', 'expectedArrived', 'userId', 'timestamp', 'status', 'message']);
  await tx.store.put(safe); await tx.done;
}
export async function removeOperation(id: string) { await (await db()).delete('operations', id); }
export async function getOperations(userId?: string) {
  if (!userId) return [];
  const operations = await (await db()).getAllFromIndex('operations', 'by-user', userId);
  return operations.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}
export async function clearDirectory() { await (await db()).clear('directory'); }
export async function clearUserData(userId: string) {
  if (!userId) return;
  const database = await db(); const tx = database.transaction(['directory', 'operations'], 'readwrite');
  const directory = tx.objectStore('directory'); const cached = await directory.get('current');
  if (cached?.user.id === userId) await directory.clear();
  const operations = tx.objectStore('operations'); const keys = await operations.index('by-user').getAllKeys(userId);
  await Promise.all(keys.map(key => operations.delete(key))); await tx.done;
}
export async function clearPrivateData() {
  const database = await db();
  const tx = database.transaction(['directory', 'operations'], 'readwrite');
  await Promise.all([tx.objectStore('directory').clear(), tx.objectStore('operations').clear()]);
  await tx.done;
}
