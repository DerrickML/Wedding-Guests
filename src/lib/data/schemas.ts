import { z } from 'zod';

export const IdSchema = z.string().min(1).max(100).regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, 'Use letters, numbers, hyphens, or underscores.');
const TimestampSchema = z.iso.datetime({ offset: true });
export const GuestSchema = z.object({
  id: IdSchema, name: z.string().trim().min(2).max(160), aliases: z.array(z.string().trim().min(1).max(160)).max(30),
  phone: z.string().trim().max(40).optional().default(''), tableId: IdSchema,
  partySize: z.number().int().min(1).max(100), category: z.string().trim().max(100), vip: z.boolean(),
  notes: z.string().max(2000), active: z.boolean(), createdAt: TimestampSchema, updatedAt: TimestampSchema,
}).strict();
export const TableSchema = z.object({
  id: IdSchema, number: z.string().trim().min(1).max(40), name: z.string().trim().max(100).default(''),
  capacity: z.number().int().min(1).max(1000), location: z.string().trim().max(160).default(''),
  notes: z.string().max(2000).default(''), active: z.boolean(),
}).strict();
export const EmailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());
const AccountCodeSchema = z.object({
  id: z.uuid(), hash: z.string().regex(/^[a-f0-9]{64}$/), email: EmailSchema,
  sentAt: TimestampSchema, expiresAt: TimestampSchema, attempts: z.number().int().min(0).max(5),
  sessionVersion: z.number().int().nonnegative(),
}).strict();
export const UserSchema = z.object({
  id: IdSchema, username: z.string().trim().min(3).max(80).regex(/^[a-zA-Z0-9._-]+$/), name: z.string().trim().min(1).max(120),
  passwordHash: z.string().regex(/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/, 'A bcrypt password hash is required.'),
  role: z.enum(['admin', 'usher']), entrance: z.string().trim().max(120).default('Main entrance'), active: z.boolean(),
  createdAt: TimestampSchema, sessionVersion: z.number().int().nonnegative().default(0),
  email: z.union([EmailSchema, z.literal('')]).optional(),
  passwordReset: AccountCodeSchema.optional(), emailChange: AccountCodeSchema.optional(),
}).strict();
export const CheckInSchema = z.object({
  id: IdSchema, guestId: IdSchema, usherId: IdSchema, event: z.enum(['CHECK_IN', 'CHECK_IN_REVERSED']),
  partyCheckedIn: z.number().int().min(1).max(1000), entrance: z.string().max(120), timestamp: TimestampSchema,
  deviceId: z.string().max(100).optional(), clientOperationId: IdSchema,
  reversesEventId: IdSchema.optional(), reason: z.string().max(1000).optional(),
  tableId: IdSchema.optional(), tableNumber: z.string().max(40).optional(), override: z.boolean().optional(),
}).strict().superRefine((value, context) => {
  if (value.event === 'CHECK_IN_REVERSED' && !value.reversesEventId) context.addIssue({ code: 'custom', path: ['reversesEventId'], message: 'A reversal must reference its original check-in.' });
  if (value.event === 'CHECK_IN' && value.reversesEventId) context.addIssue({ code: 'custom', path: ['reversesEventId'], message: 'An arrival cannot reverse an event.' });
});
export const AuditEntrySchema = z.object({
  id: IdSchema, timestamp: TimestampSchema, actorUserId: IdSchema, action: z.string().min(1).max(100),
  entityType: z.string().min(1).max(80), entityId: z.string().max(100), metadata: z.record(z.string(), z.unknown()).default({}),
  ipAddress: z.string().max(100).optional(), userAgent: z.string().max(500).optional(),
}).strict();
export const SettingsSchema = z.object({
  eventName: z.string().trim().min(1).max(120).default('The Wedding'), coupleNames: z.string().trim().max(120).default('Amelia & Oliver'),
  monogram: z.string().trim().max(12).default('A&O'), accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#31584e'),
  welcomeMessage: z.string().max(250).default('A warm welcome, a beautiful beginning.'),
  eventDate: z.iso.date().default('2026-12-19'), timezone: z.string().min(1).max(80).default('Africa/Kampala'),
  allowPartialPartyCheckIn: z.boolean().default(true), allowUsherCheckInReversal: z.boolean().default(false),
  requireReversalReason: z.boolean().default(true), allowAdminOverCapacity: z.boolean().default(false),
  showPhoneToUshers: z.boolean().default(false), showNotes: z.boolean().default(true),
  backupIntervalMinutes: z.number().int().min(1).max(1440).default(15),
  backupRetentionCount: z.number().int().min(2).max(1000).default(96), datasetVersion: z.number().int().nonnegative().default(1),
}).strict().superRefine((value, context) => {
  try { new Intl.DateTimeFormat('en', { timeZone: value.timezone }); } catch { context.addIssue({ code: 'custom', path: ['timezone'], message: 'Use a valid IANA time zone.' }); }
});

export type Guest = z.infer<typeof GuestSchema>;
export type Table = z.infer<typeof TableSchema>;
export type User = z.infer<typeof UserSchema>;
export type CheckIn = z.infer<typeof CheckInSchema>;
export type AuditEntry = z.infer<typeof AuditEntrySchema>;
export type Settings = z.infer<typeof SettingsSchema>;
export type Actor = { id: string; role?: User['role']; sessionVersion?: number; ipAddress?: string; userAgent?: string };
export type GuestState = { arrived: number; firstArrival: CheckIn | null; lastEvent: CheckIn | null };

export function getGuestStates(events: readonly CheckIn[]): Map<string, GuestState> {
  const reversed = new Set(events.filter(event => event.event === 'CHECK_IN_REVERSED').map(event => event.reversesEventId));
  const states = new Map<string, GuestState>();
  for (const event of events) {
    const state = states.get(event.guestId) ?? { arrived: 0, firstArrival: null, lastEvent: null };
    state.lastEvent = event;
    if (event.event === 'CHECK_IN' && !reversed.has(event.id)) { state.arrived += event.partyCheckedIn; state.firstArrival ??= event; }
    states.set(event.guestId, state);
  }
  return states;
}
export function getGuestState(events: readonly CheckIn[], guestId: string): GuestState {
  return getGuestStates(events.filter(event => event.guestId === guestId)).get(guestId) ?? { arrived: 0, firstArrival: null, lastEvent: null };
}

export const DatabaseSchema = z.object({
  guests: z.array(GuestSchema), tables: z.array(TableSchema), users: z.array(UserSchema),
  checkins: z.array(CheckInSchema), audit: z.array(AuditEntrySchema), settings: SettingsSchema,
}).strict().superRefine((db, ctx) => {
  const report = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message });
  for (const key of ['guests', 'tables', 'users', 'checkins', 'audit'] as const) {
    const seen = new Set<string>();
    db[key].forEach((entry, index) => { if (seen.has(entry.id)) report([key, index, 'id'], `Duplicate ID ${entry.id}.`); seen.add(entry.id); });
  }
  const usernames = new Set<string>();
  db.users.forEach((user, index) => { const value = user.username.toLowerCase(); if (usernames.has(value)) report(['users', index, 'username'], 'Usernames must be unique ignoring case.'); usernames.add(value); });
  const emails = new Set<string>();
  db.users.forEach((user, index) => { if (!user.email) return; const value = user.email.toLowerCase(); if (emails.has(value)) report(['users', index, 'email'], 'Recovery emails must be unique ignoring case.'); emails.add(value); });
  const labels = new Set<string>();
  db.tables.forEach((table, index) => { const value = table.number.toLowerCase(); if (labels.has(value)) report(['tables', index, 'number'], 'Table labels must be unique ignoring case.'); labels.add(value); });
  const tableIds = new Set(db.tables.map(table => table.id));
  const guestIds = new Set(db.guests.map(guest => guest.id));
  const userIds = new Set(db.users.map(user => user.id));
  db.guests.forEach((guest, index) => { if (!tableIds.has(guest.tableId)) report(['guests', index, 'tableId'], 'Assigned table does not exist.'); });
  const operations = new Set<string>(); const previous = new Map<string, CheckIn>(); const reversed = new Set<string>();
  db.checkins.forEach((event, index) => {
    if (!guestIds.has(event.guestId)) report(['checkins', index, 'guestId'], 'Check-in guest does not exist.');
    if (!userIds.has(event.usherId)) report(['checkins', index, 'usherId'], 'Check-in actor does not exist.');
    if (operations.has(event.clientOperationId)) report(['checkins', index, 'clientOperationId'], 'Operation IDs must be unique.');
    operations.add(event.clientOperationId);
    if (event.event === 'CHECK_IN_REVERSED') {
      const original = previous.get(event.reversesEventId ?? '');
      if (!original || original.event !== 'CHECK_IN' || original.guestId !== event.guestId || original.partyCheckedIn !== event.partyCheckedIn || reversed.has(original.id)) report(['checkins', index], 'Reversal must match one previously unreversed arrival.');
      if (original) reversed.add(original.id);
    }
    previous.set(event.id, event);
  });
  const arrivals = new Map<string, number>(); const overrides = new Set<string>();
  for (const event of db.checkins) if (event.event === 'CHECK_IN' && !reversed.has(event.id)) {
    arrivals.set(event.guestId, (arrivals.get(event.guestId) ?? 0) + event.partyCheckedIn);
    if (event.override) overrides.add(event.guestId);
  }
  for (const [index, guest] of db.guests.entries()) if ((arrivals.get(guest.id) ?? 0) > guest.partySize && !overrides.has(guest.id)) report(['guests', index, 'partySize'], 'Party size is smaller than its active arrivals.');
});
export type Database = z.infer<typeof DatabaseSchema>;
export const CheckInOperationSchema = z.object({
  guestId: IdSchema, partyCheckedIn: z.number().int().min(1).max(1000), clientOperationId: IdSchema,
  deviceId: z.string().max(100).optional(), expectedArrived: z.number().int().nonnegative().optional(), override: z.boolean().optional(),
  expectedUserId: IdSchema.optional(),
}).strict();
export type CheckInOperation = z.infer<typeof CheckInOperationSchema>;
export const BackupInfoSchema = z.object({ id: IdSchema, createdAt: TimestampSchema, label: z.string().max(100), sizeBytes: z.number().int().nonnegative() }).strict();
export type BackupInfo = z.infer<typeof BackupInfoSchema>;
export function emptyDatabase(): Database { return { guests: [], tables: [], users: [], checkins: [], audit: [], settings: SettingsSchema.parse({}) }; }
