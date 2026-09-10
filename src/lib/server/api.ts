import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { store, DataError, GuestSchema, TableSchema, UserSchema, SettingsSchema, CheckInOperationSchema, getGuestState, getGuestStates, type Database, type User, type CheckIn } from "@/lib/data";
import { requireUser, safeUser, signSession, sessionCookie, checkOrigin, rateLimit, actorFor, clientAddress, hashPassword, verifyLoginPassword, cookieValue, verifySession } from "./auth";
import { previewImport, validateImportRows } from "./imports";
import { exportReport, filterAudit } from "./exports";
import { PasswordSchema, requestPasswordReset, confirmPasswordReset, requestEmailChange, confirmEmailChange } from "./account-recovery";

function ok(data: unknown, status = 200, headers: HeadersInit = {}) {
  return Response.json({ data }, { status, headers: { "Cache-Control": "private, no-store", ...headers } });
}

async function readBody(request: Request, maximum: number) {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maximum) throw new DataError("BODY_TOO_LARGE", "Request is too large.", 413);
  const reader = request.body?.getReader();
  if (!reader) throw new DataError("MISSING_BODY", "A request body is required.");
  const chunks: Uint8Array[] = []; let length = 0;
  while (true) {
    const part = await reader.read(); if (part.done) break;
    length += part.value.byteLength;
    if (length > maximum) { await reader.cancel(); throw new DataError("BODY_TOO_LARGE", "Request is too large.", 413); }
    chunks.push(part.value);
  }
  return Buffer.concat(chunks);
}

async function json(request: Request, maximum = 128 * 1024): Promise<unknown> {
  if (!request.headers.get("content-type")?.includes("application/json")) throw new DataError("INVALID_CONTENT_TYPE", "Send JSON with Content-Type: application/json.", 415);
  const body = await readBody(request, maximum);
  try { return JSON.parse(body.toString("utf8")); } catch { throw new DataError("INVALID_JSON", "The request body is not valid JSON."); }
}

const LoginSchema = z.object({ username: z.string().trim().min(1).max(80), password: z.string().min(1).max(128) }).strict();
const GuestInputSchema = GuestSchema.omit({ id: true, createdAt: true, updatedAt: true }).extend({ aliases: z.array(z.string()).default([]), phone: z.string().default(""), category: z.string().default(""), notes: z.string().default(""), vip: z.boolean().default(false), active: z.boolean().default(true) });
const TableInputSchema = TableSchema.omit({ id: true }).extend({ active: z.boolean().default(true) });
const UserInputSchema = UserSchema.omit({ id: true, passwordHash: true, createdAt: true, sessionVersion: true, passwordReset: true, emailChange: true }).extend({ password: PasswordSchema, active: z.boolean().default(true) });

// Zod defaults also apply inside optional fields. PATCH must only change keys
// explicitly sent by the administrator, never default unrelated fields.
function onlySupplied<T extends object>(parsed: T, source: unknown): T {
  const keys = z.record(z.string(), z.unknown()).parse(source);
  return Object.fromEntries(Object.entries(parsed).filter(([key]) => Object.hasOwn(keys, key))) as T;
}

function visibleEvent(event: CheckIn | null, db: Database, user: User) {
  if (!event) return null;
  const result = { ...event, usherName: db.users.find((item) => item.id === event.usherId)?.name || "Usher" };
  if (user.role !== "admin") { delete result.deviceId; if (event.usherId !== user.id) delete result.reason; }
  return result;
}

export function directory(db: Database, user: User, request: Request) {
  const isAdmin = user.role === "admin";
  const tables = db.tables.map((table) => isAdmin ? table : { ...table, notes: "" });
  const tableById = new Map(tables.map((table) => [table.id, table]));
  const states = getGuestStates(db.checkins);
  const guests = db.guests.filter((guest) => isAdmin || guest.active).map((guest) => {
    const state = states.get(guest.id) || { arrived: 0, firstArrival: null, lastEvent: null };
    return { ...guest, phone: isAdmin || db.settings.showPhoneToUshers ? guest.phone : "", notes: isAdmin || db.settings.showNotes ? guest.notes : "", table: tableById.get(guest.tableId), state: { arrived: state.arrived, firstArrival: visibleEvent(state.firstArrival, db, user), lastEvent: visibleEvent(state.lastEvent, db, user) } };
  });
  const { backupIntervalMinutes: _interval, backupRetentionCount: _retention, allowAdminOverCapacity: _override, ...operationalSettings } = db.settings;
  void _interval; void _retention; void _override;
  const session = verifySession(cookieValue(request));
  return { user: safeUser(user), guests, tables, checkins: db.checkins.filter((event) => isAdmin || event.usherId === user.id).map((event) => visibleEvent(event, db, user)), settings: isAdmin ? db.settings : operationalSettings, version: createHash("sha256").update(JSON.stringify([db.guests, db.tables, db.checkins, db.settings, safeUser(user)])).digest("hex").slice(0, 24), syncedAt: new Date().toISOString(), sessionExpiresAt: new Date((session?.exp || 0) * 1000).toISOString() };
}

function statistics(db: Database) {
  const guests = db.guests.filter((guest) => guest.active);
  const states = getGuestStates(db.checkins); const guestIds = new Set(guests.map((guest) => guest.id));
  const expected = guests.reduce((total, guest) => total + guest.partySize, 0);
  const arrived = guests.reduce((total, guest) => total + (states.get(guest.id)?.arrived || 0), 0);
  const reversed = new Set(db.checkins.filter((event) => event.event === "CHECK_IN_REVERSED").map((event) => event.reversesEventId));
  const active = db.checkins.filter((event) => event.event === "CHECK_IN" && !reversed.has(event.id) && guestIds.has(event.guestId));
  const group = (key: (event: CheckIn) => string) => {
    const counts = new Map<string, number>(); active.forEach((event) => { const name = key(event); counts.set(name, (counts.get(name) || 0) + event.partyCheckedIn); });
    return [...counts.entries()].map(([name, count]) => ({ name, count }));
  };
  return { totalInvitations: guests.length, expected, arrived, remaining: Math.max(0, expected - arrived), percentage: expected ? arrived / expected * 100 : 0, vipExpected: guests.filter((guest) => guest.vip).reduce((total, guest) => total + guest.partySize, 0), vipArrived: guests.filter((guest) => guest.vip).reduce((total, guest) => total + (states.get(guest.id)?.arrived || 0), 0), byEntrance: group((event) => event.entrance), byUsher: group((event) => db.users.find((user) => user.id === event.usherId)?.name || "Unknown"), overTime: group((event) => event.timestamp.slice(0, 13) + ":00:00Z").map(({ name, count }) => ({ time: name, count })).sort((a, b) => a.time.localeCompare(b.time)) };
}

function ensureTable(db: Database, tableId: string, requireActive = true) {
  if (!db.tables.some((table) => table.id === tableId && (!requireActive || table.active))) throw new DataError("INVALID_TABLE", "Select an active table before saving this guest.");
}

async function login(request: Request) {
  // Venue phones commonly share one public IP. Account limits remain tighter,
  // while the IP budget permits the entire team to sign in with a few retries.
  rateLimit(`login-ip:${clientAddress(request)}`, 120, 15 * 60_000);
  const input = LoginSchema.parse(await json(request, 8 * 1024));
  rateLimit(`login-user:${input.username.toLowerCase()}`, 10, 15 * 60_000);
  const db = await store.read(); const user = db.users.find((item) => item.username.toLowerCase() === input.username.toLowerCase());
  const matches = await verifyLoginPassword(input.password, user);
  if (!matches || !user?.active) {
    await store.transact({ id: "SYSTEM", ipAddress: clientAddress(request) }, "LOGIN_FAILURE", "session", "", () => null, { allowSystem: true, metadata: { attemptedUsername: input.username } });
    throw new DataError("INVALID_CREDENTIALS", "The username or password is incorrect.", 401);
  }
  await store.transact(actorFor(user, request), "LOGIN_SUCCESS", "session", user.id, (current) => {
    const latest = current.users.find((item) => item.id === user.id);
    if (!latest?.active || latest.passwordHash !== user.passwordHash || latest.sessionVersion !== user.sessionVersion) throw new DataError("INVALID_CREDENTIALS", "The account changed. Please try signing in again.", 401);
  });
  return ok(safeUser(user), 200, { "Set-Cookie": sessionCookie(signSession(user)) });
}

async function adminResource(request: Request, resource: string, id: string | undefined, user: User) {
  const actor = actorFor(user, request); const method = request.method;
  if (method === "GET") {
    const db = await store.read();
    const states = getGuestStates(db.checkins); const tables = new Map(db.tables.map((table) => [table.id, table]));
    const values = resource === "guests" ? db.guests.map((guest) => ({ ...guest, table: tables.get(guest.tableId), state: states.get(guest.id) || { arrived: 0, firstArrival: null, lastEvent: null } })) : resource === "tables" ? db.tables : db.users.map(safeUser);
    if (!id) return ok(values);
    const item = values.find((value) => value.id === id);
    if (!item) throw new DataError("NOT_FOUND", "This record could not be found.", 404);
    return ok(resource === "guests" ? { ...item, checkins: db.checkins.filter((event) => event.guestId === id) } : item);
  }
  if (method !== "POST" && method !== "PATCH") throw new DataError("METHOD_NOT_ALLOWED", "This action is not supported.", 405);
  if ((method === "PATCH") !== Boolean(id)) throw new DataError("INVALID_REQUEST", "Use POST to create and PATCH with a record ID to edit.");
  const body = await json(request); const recordId = id || `${resource === "guests" ? "G" : resource === "tables" ? "T" : "USR"}-${randomUUID()}`;
  const now = new Date().toISOString();
  if (resource === "guests") {
    const input = id ? onlySupplied(GuestInputSchema.partial().parse(body), body) : GuestInputSchema.parse(body);
    const result = await store.transact(actor, id ? (input.active === false ? "GUEST_DEACTIVATED" : "GUEST_EDITED") : "GUEST_CREATED", "guest", recordId, (db) => {
      const existing = db.guests.find((guest) => guest.id === recordId);
      if (id && !existing) throw new DataError("NOT_FOUND", "Guest not found.", 404);
      const guest = GuestSchema.parse({ ...(existing || { id: recordId, createdAt: now }), ...input, updatedAt: now });
      ensureTable(db, guest.tableId, guest.active);
      if (getGuestState(db.checkins, guest.id).arrived > guest.partySize) throw new DataError("PARTY_SIZE_TOO_SMALL", "Party size cannot be smaller than the number already arrived.");
      if (existing) db.guests[db.guests.indexOf(existing)] = guest; else db.guests.push(guest);
      return guest;
    }, { backup: input.active === false, metadata: { fields: Object.keys(input) } });
    return ok(result, id ? 200 : 201);
  }
  if (resource === "tables") {
    const input = id ? onlySupplied(TableInputSchema.partial().parse(body), body) : TableInputSchema.parse(body);
    const result = await store.transact(actor, id ? "TABLE_EDITED" : "TABLE_CREATED", "table", recordId, (db) => {
      const existing = db.tables.find((table) => table.id === recordId);
      if (id && !existing) throw new DataError("NOT_FOUND", "Table not found.", 404);
      const table = TableSchema.parse({ ...(existing || { id: recordId }), ...input });
      if (!table.active && db.guests.some((guest) => guest.tableId === recordId && guest.active)) throw new DataError("TABLE_IN_USE", "Reassign or deactivate this table's guests before deactivating it.");
      if (db.tables.some((other) => other.id !== recordId && other.number.toLowerCase() === table.number.toLowerCase())) throw new DataError("DUPLICATE_TABLE", "Another table already uses this label.");
      if (existing) db.tables[db.tables.indexOf(existing)] = table; else db.tables.push(table);
      return table;
    }, { backup: input.active === false, metadata: { fields: Object.keys(input) } });
    return ok(result, id ? 200 : 201);
  }
  const input = id ? onlySupplied(UserInputSchema.partial().parse(body), body) : UserInputSchema.parse(body);
  const { password, ...values } = input;
  const passwordHash = password ? await hashPassword(password) : undefined;
  const result = await store.transact(actor, id ? (password ? "PASSWORD_RESET" : "USER_EDITED") : "USER_CREATED", "user", recordId, (db) => {
    const existing = db.users.find((item) => item.id === recordId);
    if (id && !existing) throw new DataError("NOT_FOUND", "User not found.", 404);
    const updated = UserSchema.parse({ ...(existing || { id: recordId, createdAt: now, sessionVersion: 0 }), ...values, ...(passwordHash ? { passwordHash } : {}) });
    if (db.users.some((other) => other.id !== recordId && other.username.toLowerCase() === updated.username.toLowerCase())) throw new DataError("DUPLICATE_USERNAME", "This username is already taken.");
    if (updated.email && db.users.some((other) => other.id !== recordId && other.email === updated.email)) throw new DataError("EMAIL_UNAVAILABLE", "This email is already registered to another team member.");
    if (existing?.active && existing.role === "admin" && (!updated.active || updated.role !== "admin") && !db.users.some((other) => other.id !== recordId && other.active && other.role === "admin")) throw new DataError("LAST_ADMIN", "Keep at least one active administrator.");
    if (existing && (passwordHash || (existing.email || "") !== (updated.email || "") || existing.active !== updated.active || existing.role !== updated.role)) {
      updated.sessionVersion = existing.sessionVersion + 1; delete updated.passwordReset; delete updated.emailChange;
    }
    if (existing) db.users[db.users.indexOf(existing)] = updated; else db.users.push(updated);
    return safeUser(updated);
  }, { backup: input.active === false, metadata: { fields: Object.keys(values), passwordReset: Boolean(password) } });
  return ok(result, id ? 200 : 201);
}

export async function handleApi(request: Request) {
  const url = new URL(request.url); const path = url.pathname.replace(/^\/api\//, "").split("/"); const method = request.method;
  try {
    if (!["GET", "HEAD", "OPTIONS"].includes(method)) checkOrigin(request);
    if (path.join("/") === "auth/login" && method === "POST") return await login(request);
    if (path.join("/") === "auth/password-reset/request" && method === "POST") return ok(await requestPasswordReset(request, await json(request, 8 * 1024)));
    if (path.join("/") === "auth/password-reset/confirm" && method === "POST") return ok(await confirmPasswordReset(request, await json(request, 8 * 1024)), 200, { "Set-Cookie": sessionCookie("", true) });
    if (path.join("/") === "auth/logout" && method === "POST") {
      try {
        const user = await requireUser(request);
        rateLimit(`write:${user.id}`, 180);
        await store.transact(actorFor(user, request), "LOGOUT", "session", user.id, (db) => { const current = db.users.find((item) => item.id === user.id); if (current) current.sessionVersion += 1; });
      } catch (error) {
        // Expired, revoked or already-cleared sessions still need a successful
        // local sign-out so the browser can purge its private offline directory.
        if (!(error instanceof DataError) || error.status !== 401) throw error;
      }
      return ok({ loggedOut: true }, 200, { "Set-Cookie": sessionCookie("", true) });
    }
    const adminOnly = path[0] === "admin"; const user = await requireUser(request, adminOnly); const actor = actorFor(user, request);
    if (!["GET", "HEAD"].includes(method)) { rateLimit(`write:${user.id}`, 180); if (adminOnly) rateLimit(`admin:${user.id}`, 60); }
    if (path.join("/") === "auth/me" && method === "GET") return ok(safeUser(user));
    if (path.join("/") === "auth/email-change/request" && method === "POST") return ok(await requestEmailChange(request, user, await json(request, 8 * 1024)));
    if (path.join("/") === "auth/email-change/confirm" && method === "POST") {
      const updated = await confirmEmailChange(request, user, await json(request, 8 * 1024));
      return ok(safeUser(updated), 200, { "Set-Cookie": sessionCookie(signSession(updated)) });
    }
    if (["sync/bootstrap", "sync/changes", "usher/bootstrap"].includes(path.join("/")) && method === "GET") {
      const data = directory(await store.read(), user, request);
      if (path[1] === "changes" && url.searchParams.get("version") === data.version) return ok({ unchanged: true, version: data.version, syncedAt: data.syncedAt, sessionExpiresAt: data.sessionExpiresAt });
      return ok(data);
    }
    if (["checkins", "sync/checkins"].includes(path.join("/")) && method === "POST") {
      const input = CheckInOperationSchema.parse(await json(request));
      return ok(await store.checkIn(actor, input));
    }
    if (path[0] === "checkins" && path[2] === "reverse" && path.length === 3 && method === "POST") {
      const input = z.object({ reason: z.string().trim().max(1000).default(""), clientOperationId: z.string().max(100).optional(), deviceId: z.string().max(100).optional() }).strict().parse(await json(request));
      return ok(await store.reverse(actor, path[1], input.reason));
    }
    if (path.join("/") === "usher/recent" && method === "GET") { const db = await store.read(); return ok(db.checkins.filter((event) => event.usherId === user.id).slice(-100).reverse()); }
    if (adminOnly) {
      const resource = path[1]; const id = path[2];
      if (["guests", "tables", "users"].includes(resource) && path.length <= 3) return await adminResource(request, resource, id, user);
      if (resource === "overview" && method === "GET") { const db = await store.read(); return ok({ ...directory(db, user, request), users: db.users.map(safeUser), stats: statistics(db) }); }
      if (resource === "settings") {
        if (method === "GET") return ok((await store.read()).settings);
        if (method === "PATCH") {
          const input = z.record(z.string(), z.unknown()).parse(await json(request));
          if ("datasetVersion" in input) throw new DataError("READ_ONLY_FIELD", "Dataset version is managed automatically.");
          return ok(await store.transact(actor, "SETTINGS_CHANGED", "settings", "event", (db) => { db.settings = SettingsSchema.parse({ ...db.settings, ...input }); return db.settings; }, { metadata: { fields: Object.keys(input) } }));
        }
      }
      if (resource === "audit" && method === "GET") return ok(filterAudit((await store.read()).audit, url.searchParams).reverse());
      if (resource === "checkins" && method === "GET") return ok((await store.read()).checkins);
      if (resource === "system" && method === "GET") return ok(await store.health());
      if (resource === "backups") {
        if (!id && method === "GET") return ok(await store.listBackups());
        if (!id && method === "POST") return ok(await store.backup(actor, "manual"), 201);
        if (id && path[3] === "download" && method === "GET") {
          const snapshot = await store.readBackup(id);
          await store.transact(actor, "BACKUP_DOWNLOADED", "backup", id, () => null);
          return new Response(JSON.stringify(snapshot, null, 2), { headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="backup-${id}.json"`, "Cache-Control": "private, no-store" } });
        }
        if (id && path[3] === "restore" && method === "POST") { rateLimit(`restore:${user.id}`, 3, 5 * 60_000); return ok(await store.restore(actor, id)); }
      }
      if (resource === "import" && id === "preview" && method === "POST") {
        rateLimit(`import:${user.id}`, 12);
        const contentType = request.headers.get("content-type") || "";
        if (!contentType.toLowerCase().startsWith("multipart/form-data;")) throw new DataError("INVALID_CONTENT_TYPE", "Upload an Excel or CSV file using multipart form data.", 415);
        const bytes = await readBody(request, 9 * 1024 * 1024);
        let form: FormData;
        try { form = await new Response(new Uint8Array(bytes), { headers: { "Content-Type": contentType } }).formData(); } catch { throw new DataError("INVALID_MULTIPART", "The uploaded form could not be read. Select the file again."); }
        const file = form.get("file");
        if (!(file instanceof File)) throw new DataError("MISSING_FILE", "Choose an Excel or CSV file.");
        let mapping: unknown = undefined;
        if (form.get("mapping")) { try { mapping = JSON.parse(String(form.get("mapping"))); } catch { throw new DataError("INVALID_MAPPING", "The column mapping is invalid."); } }
        const result = await previewImport(file, mapping, await store.read());
        await store.transact(actor, "IMPORT_PREVIEWED", "import", "guests", () => null, { metadata: { totalRows: result.totalRows, errorCount: result.errors.length } });
        return ok(result);
      }
      if (resource === "import" && id === "apply" && method === "POST") {
        const input = z.object({ rows: z.array(z.unknown()).min(1).max(10_000) }).strict().parse(await json(request, 8 * 1024 * 1024));
        return ok(await store.transact(actor, "GUEST_IMPORT", "guest", "bulk", (db) => {
          const result = validateImportRows(input.rows, db);
          if (result.errors.length) throw new DataError("IMPORT_INVALID", "Resolve all row errors before importing. No guests were changed.", 422, { errors: result.errors });
          db.guests.push(...result.guests); return { imported: result.guests.length, warnings: result.warnings };
        }, { backup: true, metadata: { rowCount: input.rows.length } }));
      }
      if (resource === "export" && ["guests", "checkins", "audit"].includes(id) && method === "GET") {
        const format = url.searchParams.get("format") || "csv";
        if (!["csv", "xlsx"].includes(format)) throw new DataError("INVALID_FORMAT", "Choose CSV or Excel format.");
        await store.transact(actor, "DATA_EXPORTED", id, "", () => null, { metadata: { format } });
        return await exportReport(await store.read(), id, format, url.searchParams);
      }
    }
    throw new DataError("NOT_FOUND", "This API endpoint does not exist.", 404);
  } catch (error) {
    if (path[0] === "admin" && path[1] === "import") console.warn(JSON.stringify({ level: "warn", event: "import_failed", operation: path[2], code: error instanceof DataError ? error.code : error instanceof z.ZodError ? "VALIDATION_ERROR" : "INTERNAL_ERROR" }));
    if (error instanceof z.ZodError) return Response.json({ error: "Please check the highlighted fields.", code: "VALIDATION_ERROR", details: error.issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })) }, { status: 422, headers: { "Cache-Control": "private, no-store" } });
    if (error instanceof DataError) {
      if (error.status >= 500 || error.status === 409) console.error(JSON.stringify({ level: error.status >= 500 ? "error" : "warn", event: "api_error", code: error.code, path: url.pathname }));
      return Response.json({ error: error.message, code: error.code, ...(error.details ? { details: error.details } : {}) }, { status: error.status, headers: { "Cache-Control": "private, no-store", ...(error.status === 429 ? { "Retry-After": "60" } : {}) } });
    }
    console.error(JSON.stringify({ level: "error", event: "unexpected_api_error", path: url.pathname, error: error instanceof Error ? error.name : "UnknownError" }));
    return Response.json({ error: "The server could not complete this action. Contact the administrator and try again.", code: "INTERNAL_ERROR" }, { status: 500, headers: { "Cache-Control": "private, no-store" } });
  }
}
