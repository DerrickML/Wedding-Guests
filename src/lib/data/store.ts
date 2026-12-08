import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import lockfile from 'proper-lockfile';
import { z } from 'zod';
import { Actor, BackupInfo, BackupInfoSchema, CheckIn, CheckInOperation, CheckInOperationSchema, Database, DatabaseSchema, IdSchema, emptyDatabase, getGuestState } from './schemas';

const FILES = { guests: 'guests.json', tables: 'tables.json', users: 'users.json', checkins: 'checkins.json', audit: 'audit-log.json', settings: 'settings.json' } as const;
const JournalSchema = z.object({ version: z.literal(1), id: IdSchema, createdAt: z.iso.datetime(), data: DatabaseSchema }).strict();
const AUTH_ACTIONS = new Set(['LOGIN_SUCCESS', 'LOGIN_FAILURE', 'LOGOUT', 'EMAIL_CHANGE_REQUESTED', 'EMAIL_CHANGE_ATTEMPT']);
const DATA_ERROR_MARKER = Symbol.for('ever-after.data-error');
export class DataError extends Error {
  constructor(public code: string, message: string, public status = 400, public details?: unknown) { super(message); this.name = 'DataError'; Object.defineProperty(this, DATA_ERROR_MARKER, { value: true }); }
  static [Symbol.hasInstance](value: unknown): boolean { return value instanceof Error && (value as Error & { [DATA_ERROR_MARKER]?: boolean })[DATA_ERROR_MARKER] === true; }
}
export function logEvent(level: 'info' | 'warn' | 'error', event: string, details: Record<string, unknown> = {}) {
  console[level](JSON.stringify({ timestamp: new Date().toISOString(), event, ...details }));
}
function describeError(error: unknown) { return error instanceof Error ? error.message : 'Unknown error'; }
function isMissing(error: unknown) { return (error as NodeJS.ErrnoException)?.code === 'ENOENT'; }
async function syncDirectory(directory: string) {
  if (process.platform === 'win32') return;
  const handle = await fs.open(directory, 'r');
  try { await handle.sync(); } finally { await handle.close(); }
}
/** The temporary file and destination must share a filesystem; flush before rename. */
export async function atomicWriteJson(filename: string, value: unknown): Promise<void> {
  const temporary = `${filename}.${randomUUID()}.tmp`;
  let handle: Awaited<ReturnType<typeof fs.open>> | undefined;
  try {
    handle = await fs.open(temporary, 'wx', 0o600);
    await handle.writeFile(`${JSON.stringify(value, null, 2)}\n`, 'utf8');
    await handle.sync(); await handle.close(); handle = undefined;
    await fs.rename(temporary, filename);
    await syncDirectory(path.dirname(filename));
  } finally { if (handle) await handle.close(); await fs.rm(temporary, { force: true }); }
}
function cleanMetadata(metadata: Record<string, unknown>): Record<string, unknown> {
  const scrub = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(scrub);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([key]) => !/password|secret|token|cookie|authorization/i.test(key)).map(([key, item]) => [key, scrub(item)]));
    return value;
  };
  return scrub(metadata) as Record<string, unknown>;
}
type TransactionOptions = { backup?: boolean; allowSystem?: boolean; metadata?: Record<string, unknown> };
type StoreOptions = { dataDir?: string; backupDir?: string };

/** All reads and writes share the same process queue and cross-process exclusive directory lock. */
export class JsonStore {
  readonly dataDir: string;
  readonly backupDir: string;
  private queue: Promise<unknown> = Promise.resolve();
  private timer?: ReturnType<typeof setTimeout>;
  private stopping = false;
  constructor(options: StoreOptions = {}) {
    this.dataDir = path.resolve(/* turbopackIgnore: true */ options.dataDir ?? process.env.DATA_DIR ?? path.join(process.cwd(), 'data'));
    this.backupDir = path.resolve(/* turbopackIgnore: true */ options.backupDir ?? process.env.BACKUP_DIR ?? path.join(process.cwd(), 'backups'));
    if (this.dataDir === this.backupDir || this.backupDir.startsWith(`${this.dataDir}${path.sep}`) || this.dataDir.startsWith(`${this.backupDir}${path.sep}`)) throw new DataError('INVALID_DIRECTORIES', 'Data and backup directories must be separate, without nesting.', 500);
  }
  private async locked<T>(operation: () => Promise<T>): Promise<T> {
    if (this.stopping) throw new DataError('SHUTTING_DOWN', 'The application is restarting. Please try again.', 503);
    const current = this.queue.catch(() => undefined).then(async () => {
      await fs.mkdir(this.dataDir, { recursive: true, mode: 0o700 });
      let release: (() => Promise<void>) | undefined;
      try {
        release = await lockfile.lock(this.dataDir, { realpath: false, stale: 30_000, update: 10_000, retries: { retries: 50, factor: 1, minTimeout: 100, maxTimeout: 200, randomize: true } });
        return await operation();
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === 'ELOCKED') { logEvent('error', 'datastore_lock_timeout'); throw new DataError('STORE_BUSY', 'The guest list is busy. Your operation is safe to retry.', 503); }
        throw error;
      } finally { if (release) await release(); }
    });
    this.queue = current;
    return current;
  }
  private async load(directory = this.dataDir): Promise<Database> {
    const raw: Record<string, unknown> = {};
    for (const [key, filename] of Object.entries(FILES)) {
      try { raw[key] = JSON.parse(await fs.readFile(path.join(directory, filename), 'utf8')); }
      catch (error) {
        logEvent('error', 'datastore_validation_failure', { file: filename, kind: isMissing(error) ? 'missing' : 'unreadable_json' });
        throw new DataError('DATA_INVALID', `${filename} is missing or invalid JSON. The original file has been preserved. Run validate-data or restore a verified backup.`, 503);
      }
    }
    const parsed = DatabaseSchema.safeParse(raw);
    if (!parsed.success) {
      const problems = parsed.error.issues.map(issue => ({ path: issue.path.join('.'), message: issue.message }));
      logEvent('error', 'datastore_validation_failure', { problems });
      throw new DataError('DATA_INVALID', 'Datastore validation failed. Original files have been preserved. Run validate-data for details.', 503, problems);
    }
    return parsed.data;
  }
  private async recoverJournal(): Promise<void> {
    const filename = path.join(this.dataDir, 'journal', 'pending.json');
    let raw: unknown;
    try { raw = JSON.parse(await fs.readFile(filename, 'utf8')); }
    catch (error) { if (isMissing(error)) return; throw new DataError('JOURNAL_INVALID', 'The pending transaction journal is invalid. It has been preserved for recovery.', 503); }
    const parsed = JournalSchema.safeParse(raw);
    if (!parsed.success) throw new DataError('JOURNAL_INVALID', 'The pending transaction journal failed validation. No recovery files were written.', 503, parsed.error.issues.map(issue => ({ path: issue.path.join('.'), message: issue.message })));
    logEvent('warn', 'journal_recovery_started', { transactionId: parsed.data.id });
    await this.writeSnapshot(this.dataDir, parsed.data.data);
    await fs.unlink(filename); await syncDirectory(path.dirname(filename));
    logEvent('info', 'journal_recovery_complete', { transactionId: parsed.data.id });
  }
  private async writeSnapshot(directory: string, database: Database): Promise<void> {
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    for (const [key, filename] of Object.entries(FILES)) await atomicWriteJson(path.join(directory, filename), database[key as keyof Database]);
  }
  private async commit(database: Database): Promise<void> {
    const validated = DatabaseSchema.parse(database);
    const journalDir = path.join(this.dataDir, 'journal');
    await fs.mkdir(journalDir, { recursive: true, mode: 0o700 });
    const filename = path.join(journalDir, 'pending.json');
    await atomicWriteJson(filename, { version: 1, id: `TX-${randomUUID()}`, createdAt: new Date().toISOString(), data: validated });
    await this.writeSnapshot(this.dataDir, validated);
    await fs.unlink(filename); await syncDirectory(journalDir);
  }
  async initialize(): Promise<Database> {
    return this.locked(async () => {
      await this.recoverJournal();
      const existing = await fs.readdir(this.dataDir);
      const hasData = Object.values(FILES).some(filename => existing.includes(filename));
      if (!hasData) {
        // A genuinely empty installation may initialize; partial/corrupt installations never reset.
        if (existing.length > 0) throw new DataError('DATA_INVALID', 'Datastore files are missing from an existing data directory. Original contents were preserved; restore a verified backup.', 503);
        const db = emptyDatabase(); await this.commit(db); logEvent('info', 'datastore_initialized'); return db;
      }
      const db = await this.load(); logEvent('info', 'datastore_validated', { guests: db.guests.length }); return db;
    });
  }
  async read(): Promise<Database> { return this.locked(async () => { await this.recoverJournal(); return this.load(); }); }
  private authorize(db: Database, actor: Actor, admin = true, allowSystem = false) {
    if (actor.id === 'SYSTEM' && allowSystem) return undefined;
    const user = db.users.find(user => user.id === actor.id && user.active);
    if (!user) throw new DataError('UNAUTHORIZED', 'Please sign in again.', 401);
    if (actor.sessionVersion !== undefined && actor.sessionVersion !== user.sessionVersion) throw new DataError('SESSION_EXPIRED', 'Your session changed. Please sign in again.', 401);
    if (admin && user.role !== 'admin') throw new DataError('FORBIDDEN', 'An administrator account is required.', 403);
    return user;
  }
  private audit(db: Database, actor: Actor, action: string, entityType: string, entityId: string, metadata: Record<string, unknown> = {}) {
    db.audit.push({ id: `AUD-${randomUUID()}`, timestamp: new Date().toISOString(), actorUserId: actor.id, action, entityType, entityId,
      metadata: cleanMetadata(metadata), ...(actor.ipAddress ? { ipAddress: actor.ipAddress.slice(0, 100) } : {}), ...(actor.userAgent ? { userAgent: actor.userAgent.slice(0, 500) } : {}) });
  }
  async transact<T>(actor: Actor, action: string, entityType: string, entityId: string, mutator: (db: Database) => T | Promise<T>, options: TransactionOptions = {}): Promise<T> {
    return this.locked(async () => {
      await this.recoverJournal(); const db = await this.load();
      this.authorize(db, actor, !AUTH_ACTIONS.has(action), options.allowSystem ?? false);
      const previousAdmins = db.users.filter(user => user.active && user.role === 'admin').length;
      const beforeVersion = db.settings.datasetVersion;
      if (options.backup) {
        const backup = await this.snapshot(db, `before-${action.toLowerCase()}`);
        this.audit(db, actor, 'BACKUP_CREATED', 'backup', backup.id, { beforeAction: action });
      }
      const result = await mutator(db);
      if (previousAdmins > 0 && !db.users.some(user => user.active && user.role === 'admin')) throw new DataError('LAST_ADMIN', 'Keep at least one active administrator account.', 409);
      db.settings.datasetVersion = beforeVersion + 1;
      this.audit(db, actor, action, entityType, entityId, options.metadata);
      const validated = DatabaseSchema.safeParse(db);
      if (!validated.success) throw new DataError('VALIDATION_ERROR', 'This change would create invalid guest data.', 422, validated.error.issues.map(issue => ({ path: issue.path.join('.'), message: issue.message })));
      await this.commit(validated.data);
      return result;
    });
  }
  async checkIn(actor: Actor, operation: CheckInOperation) {
    const parsed = CheckInOperationSchema.safeParse(operation);
    if (!parsed.success) throw new DataError('VALIDATION_ERROR', 'Check the guest and party count.', 422, parsed.error.flatten());
    const input = parsed.data;
    return this.locked(async () => {
      await this.recoverJournal(); const db = await this.load(); const user = this.authorize(db, actor, false)!;
      if (input.expectedUserId && input.expectedUserId !== user.id) throw new DataError('SESSION_CHANGED', 'The signed-in account changed. Sign in as the original usher to sync this saved check-in.', 401);
      const existing = db.checkins.find(event => event.clientOperationId === input.clientOperationId);
      if (existing) {
        if (existing.event !== 'CHECK_IN' || existing.guestId !== input.guestId || existing.partyCheckedIn !== input.partyCheckedIn || existing.usherId !== actor.id) throw new DataError('OPERATION_MISMATCH', 'This operation ID was already used for a different check-in.', 409);
        return { event: existing, state: getGuestState(db.checkins, existing.guestId), idempotent: true };
      }
      const guest = db.guests.find(guest => guest.id === input.guestId && guest.active);
      if (!guest) throw new DataError('GUEST_UNAVAILABLE', 'This guest is no longer active. Please ask the help desk.', 404);
      const table = db.tables.find(table => table.id === guest.tableId && table.active);
      if (!table) throw new DataError('TABLE_UNAVAILABLE', 'This table is inactive. Please ask the help desk to confirm the assignment.', 409);
      const state = getGuestState(db.checkins, guest.id);
      const details = { state, existingCheckIn: state.lastEvent, usherName: db.users.find(user => user.id === state.lastEvent?.usherId)?.name };
      const override = input.override === true && user.role === 'admin' && db.settings.allowAdminOverCapacity;
      if (input.override && !override) throw new DataError('FORBIDDEN', 'An enabled administrator override is required.', 403);
      if (input.expectedArrived !== undefined && input.expectedArrived !== state.arrived) {
        logEvent('warn', 'checkin_sync_conflict', { guestId: guest.id, clientOperationId: input.clientOperationId });
        throw new DataError('CHECKIN_CONFLICT', 'The arrival count changed on another device. Review the latest count before checking in.', 409, details);
      }
      if (state.arrived >= guest.partySize && !override) throw new DataError('ALREADY_CHECKED_IN', 'This guest was already checked in.', 409, details);
      if (state.arrived > 0 && input.expectedArrived === undefined && !override) throw new DataError('CHECKIN_CONFLICT', 'Part of this party has already arrived. Refresh the guest before adding arrivals.', 409, details);
      if (state.arrived + input.partyCheckedIn > guest.partySize && !override) throw new DataError('PARTY_LIMIT', 'The arrival count cannot exceed the reserved party size.', 409, details);
      if (!db.settings.allowPartialPartyCheckIn && input.partyCheckedIn !== guest.partySize - state.arrived && !override) throw new DataError('PARTIAL_DISABLED', 'Please check in the entire remaining party.', 422);
      const event: CheckIn = { id: `CHK-${randomUUID()}`, guestId: guest.id, usherId: user.id, event: 'CHECK_IN', partyCheckedIn: input.partyCheckedIn,
        entrance: user.entrance, timestamp: new Date().toISOString(), clientOperationId: input.clientOperationId, tableId: table.id, tableNumber: table.number,
        ...(input.deviceId ? { deviceId: input.deviceId } : {}), ...(override ? { override: true } : {}) };
      db.checkins.push(event); db.settings.datasetVersion += 1;
      this.audit(db, actor, 'GUEST_CHECKED_IN', 'guest', guest.id, { partyCheckedIn: event.partyCheckedIn, entrance: event.entrance, clientOperationId: event.clientOperationId, override });
      await this.commit(db); return { event, state: getGuestState(db.checkins, guest.id), idempotent: false };
    });
  }
  async reverse(actor: Actor, eventId: string, reason = '') {
    IdSchema.parse(eventId);
    if (typeof reason !== 'string' || reason.length > 1000) throw new DataError('VALIDATION_ERROR', 'Use a reason of up to 1,000 characters.', 422);
    return this.locked(async () => {
      await this.recoverJournal(); const db = await this.load(); const user = this.authorize(db, actor, false)!;
      if (user.role !== 'admin' && !db.settings.allowUsherCheckInReversal) throw new DataError('FORBIDDEN', 'Ask an administrator to reverse this check-in.', 403);
      const original = db.checkins.find(event => event.id === eventId && event.event === 'CHECK_IN');
      if (!original) throw new DataError('NOT_FOUND', 'The check-in was not found.', 404);
      if (user.role !== 'admin' && original.usherId !== user.id) throw new DataError('FORBIDDEN', 'You can only reverse your own check-ins.', 403);
      if (db.settings.requireReversalReason && !reason.trim()) throw new DataError('REASON_REQUIRED', 'Please give a reason for this reversal.', 422);
      const previous = db.checkins.find(event => event.reversesEventId === original.id);
      if (previous) return { event: previous, state: getGuestState(db.checkins, original.guestId), idempotent: true };
      const event: CheckIn = { id: `CHK-${randomUUID()}`, guestId: original.guestId, usherId: user.id, event: 'CHECK_IN_REVERSED', partyCheckedIn: original.partyCheckedIn,
        entrance: user.entrance, timestamp: new Date().toISOString(), clientOperationId: `REV-${randomUUID()}`, reversesEventId: original.id, reason: reason.trim(), tableId: original.tableId, tableNumber: original.tableNumber };
      db.checkins.push(event); db.settings.datasetVersion += 1;
      this.audit(db, actor, 'CHECK_IN_REVERSED', 'guest', original.guestId, { checkInId: original.id, reason: event.reason, partyCheckedIn: event.partyCheckedIn });
      await this.commit(db); return { event, state: getGuestState(db.checkins, original.guestId), idempotent: false };
    });
  }
  private backupPath(id: string) {
    if (!IdSchema.safeParse(id).success || !/^\d{4}-\d{2}-\d{2}T[\d-]+Z-[a-f0-9]{8}$/.test(id)) throw new DataError('INVALID_BACKUP', 'Invalid backup identifier.', 400);
    const destination = path.resolve(this.backupDir, id);
    if (path.dirname(destination) !== this.backupDir) throw new DataError('INVALID_BACKUP', 'Invalid backup path.', 400);
    return destination;
  }
  private async snapshot(db: Database, label: string): Promise<BackupInfo> {
    const now = new Date().toISOString(); const id = `${now.replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`;
    const destination = this.backupPath(id); const temporary = path.join(this.backupDir, `.pending-${id}`);
    let ownsTemporary = false;
    try {
      await fs.mkdir(this.backupDir, { recursive: true, mode: 0o700 });
      await fs.mkdir(temporary, { mode: 0o700 });
      ownsTemporary = true;
      await this.writeSnapshot(temporary, DatabaseSchema.parse(db)); await this.load(temporary);
      const sizes = await Promise.all(Object.values(FILES).map(async filename => (await fs.stat(path.join(temporary, filename))).size));
      const info: BackupInfo = { id, createdAt: now, label: label.slice(0, 100), sizeBytes: sizes.reduce((sum, size) => sum + size, 0) };
      await atomicWriteJson(path.join(temporary, 'manifest.json'), info);
      await fs.rename(temporary, destination);
      ownsTemporary = false;
      await syncDirectory(this.backupDir);
      await this.prune(db.settings.backupRetentionCount); logEvent('info', 'backup_created', { id, label }); return info;
    } catch (error) { logEvent('error', 'backup_failed', { reason: describeError(error) }); throw new DataError('BACKUP_FAILED', 'The required backup could not be created. No requested data changes were applied.', 503); }
    finally {
      if (ownsTemporary) {
        if (path.dirname(path.resolve(temporary)) !== this.backupDir || !path.basename(temporary).startsWith('.pending-')) throw new DataError('INVALID_BACKUP', 'Refusing to remove an unexpected temporary backup path.', 500);
        try {
          await fs.rm(temporary, { force: true, recursive: true });
        } catch (error) {
          logEvent('warn', 'backup_cleanup_failed', { reason: describeError(error) });
        }
      }
    }
  }
  private async listUnlocked(): Promise<BackupInfo[]> {
    let entries: string[];
    try { entries = await fs.readdir(this.backupDir); } catch (error) { if (isMissing(error)) return []; throw error; }
    const backups: BackupInfo[] = [];
    for (const id of entries) {
      if (!/^\d{4}-\d{2}-\d{2}T[\d-]+Z-[a-f0-9]{8}$/.test(String(id))) continue;
      try {
        const destination = this.backupPath(String(id));
        const stat = await fs.lstat(destination); if (!stat.isDirectory() || stat.isSymbolicLink()) continue;
        const info = BackupInfoSchema.parse(JSON.parse(await fs.readFile(path.join(destination, 'manifest.json'), 'utf8')));
        if (info.id !== id) continue;
        backups.push(info);
      } catch { logEvent('warn', 'invalid_backup_manifest', { id }); }
    }
    return backups.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  private async prune(retention: number) {
    const backups = await this.listUnlocked();
    for (const backup of backups.slice(retention)) await fs.rm(this.backupPath(backup.id), { recursive: true });
  }
  async backup(actor: Actor = { id: 'SYSTEM' }, label = 'manual'): Promise<BackupInfo> {
    return this.locked(async () => { await this.recoverJournal(); const db = await this.load(); this.authorize(db, actor, true, actor.id === 'SYSTEM');
      const info = await this.snapshot(db, label); this.audit(db, actor, 'BACKUP_CREATED', 'backup', info.id, { label }); await this.commit(db); return info; });
  }
  async listBackups(): Promise<BackupInfo[]> { return this.locked(() => this.listUnlocked()); }
  private async backupData(id: string): Promise<Database> {
    const destination = this.backupPath(id);
    const stat = await fs.lstat(destination).catch(() => null);
    if (!stat?.isDirectory() || stat.isSymbolicLink()) throw new DataError('BACKUP_NOT_FOUND', 'The backup was not found.', 404);
    const info = BackupInfoSchema.parse(JSON.parse(await fs.readFile(path.join(destination, 'manifest.json'), 'utf8')));
    if (info.id !== id) throw new DataError('INVALID_BACKUP', 'Backup manifest does not match the selected backup.', 422);
    return this.load(destination);
  }
  async readBackup(id: string): Promise<Database> { return this.locked(() => this.backupData(id)); }
  async restore(actor: Actor, id: string): Promise<{ id: string; preRestoreBackup: BackupInfo }> {
    return this.locked(async () => {
      await this.recoverJournal(); const current = await this.load(); this.authorize(current, actor, true, actor.id === 'SYSTEM');
      const restored = await this.backupData(id);
      if (!restored.users.some(user => user.active && user.role === 'admin')) throw new DataError('NO_ADMIN', 'This backup has no active administrator. Create an administrator in a verified recovery copy first.', 409);
      const preRestoreBackup = await this.snapshot(current, 'pre-restore');
      // Invalidate all cookies, including cookies issued after the selected snapshot.
      for (const user of restored.users) { user.sessionVersion = Math.max(user.sessionVersion, current.users.find(item => item.id === user.id)?.sessionVersion ?? 0) + 1; delete user.passwordReset; delete user.emailChange; }
      restored.settings.datasetVersion = Math.max(restored.settings.datasetVersion, current.settings.datasetVersion) + 1;
      const historicalIds = new Set(restored.audit.map(entry => entry.id));
      restored.audit.push(...current.audit.filter(entry => !historicalIds.has(entry.id)));
      this.audit(restored, actor, 'BACKUP_RESTORED', 'backup', id, { preRestoreBackup: preRestoreBackup.id }); await this.commit(restored);
      return { id, preRestoreBackup };
    });
  }
  /** Explicit CLI recovery preserves every damaged source byte before applying a valid snapshot. */
  async recoverFromBackup(id: string): Promise<{ id: string; preservedAt: string }> {
    return this.locked(async () => {
      const restored = await this.backupData(id);
      if (!restored.users.some(user => user.active && user.role === 'admin')) throw new DataError('NO_ADMIN', 'Recovery backup must contain an active administrator.', 409);
      const preservedAt = path.join(this.backupDir, `RECOVERY-${Date.now()}-${randomUUID().slice(0, 8)}`);
      await fs.mkdir(this.backupDir, { recursive: true, mode: 0o700 });
      await fs.cp(this.dataDir, preservedAt, { recursive: true, force: false, errorOnExist: true });
      // Old valid cookies must remain invalid even if the broken source cannot supply versions.
      for (const user of restored.users) { user.sessionVersion = Date.now(); delete user.passwordReset; delete user.emailChange; }
      restored.settings.datasetVersion = Date.now();
      this.audit(restored, { id: 'SYSTEM' }, 'CORRUPT_DATA_RECOVERED', 'backup', id, { preservedAt: path.basename(preservedAt) });
      await this.commit(restored); return { id, preservedAt };
    });
  }
  async health() {
    return this.locked(async () => {
      await this.recoverJournal(); const db = await this.load();
      const testFile = path.join(this.dataDir, `.health-${randomUUID()}.json`);
      await atomicWriteJson(testFile, { writeTest: true }); await fs.unlink(testFile);
      const active = db.guests.filter(guest => guest.active); const backups = await this.listUnlocked();
      return { valid: true as const, guests: active.length, expectedAttendees: active.reduce((sum, guest) => sum + guest.partySize, 0), activeUsers: db.users.filter(user => user.active).length,
        activeAdmins: db.users.filter(user => user.active && user.role === 'admin').length, unassignedGuests: active.filter(guest => !db.tables.some(table => table.id === guest.tableId && table.active)).length,
        overCapacityTables: db.tables.filter(table => table.active && active.filter(guest => guest.tableId === table.id).reduce((sum, guest) => sum + guest.partySize, 0) > table.capacity).length,
        lastBackup: backups[0] ?? null, datasetVersion: db.settings.datasetVersion, writeTest: true as const };
    });
  }
  async startBackupScheduler(): Promise<void> {
    if (this.timer || this.stopping) return;
    const tick = async () => {
      try { await this.backup({ id: 'SYSTEM' }, 'scheduled'); } catch (error) { logEvent('error', 'scheduled_backup_failed', { reason: describeError(error) }); }
      this.timer = undefined; if (!this.stopping) await this.startBackupScheduler();
    };
    const db = await this.read(); this.timer = setTimeout(() => { void tick().catch(error => logEvent('error', 'backup_scheduler_failed', { reason: describeError(error) })); }, db.settings.backupIntervalMinutes * 60_000); this.timer.unref();
  }
  async close(): Promise<void> { this.stopping = true; if (this.timer) clearTimeout(this.timer); await this.queue.catch(() => undefined); }
}
// Production bundles share lifecycle state. Development re-evaluations must use fresh
// methods/schemas; filesystem locks still coordinate HMR instances safely.
const runtime = globalThis as typeof globalThis & { __everAfterStores?: Map<string, JsonStore> };
const configuredStore = new JsonStore();
const storeKey = JSON.stringify([configuredStore.dataDir, configuredStore.backupDir]);
if (process.env.NODE_ENV === 'production') {
  runtime.__everAfterStores ??= new Map<string, JsonStore>();
  if (!runtime.__everAfterStores.has(storeKey)) runtime.__everAfterStores.set(storeKey, configuredStore);
}
export const store = process.env.NODE_ENV === 'production' ? runtime.__everAfterStores!.get(storeKey)! : configuredStore;
