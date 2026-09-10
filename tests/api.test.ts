import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import ExcelJS from "exceljs";
import type { JsonStore, Database } from "@/lib/data";

let temporary: string;
let store: JsonStore;
let handleApi: typeof import("@/lib/server/api").handleApi;
let auth: typeof import("@/lib/server/auth");
let seed: Database;
const origin = "http://localhost:3000";
const password = "Reception-Testing-2026";

async function call(route: string, method = "GET", body?: unknown, cookie?: string) {
  const headers = new Headers({ Origin: origin });
  if (cookie) headers.set("Cookie", cookie);
  if (body !== undefined && !(body instanceof FormData)) headers.set("Content-Type", "application/json");
  return handleApi(new Request(`${origin}/api/${route}`, { method, headers, body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body) }));
}
async function login(username = "admin") {
  const response = await call("auth/login", "POST", { username, password });
  expect(response.status).toBe(200);
  return response.headers.get("Set-Cookie")!.split(";")[0];
}

beforeAll(async () => {
  temporary = await mkdtemp(path.join(os.tmpdir(), "wedding-api-"));
  vi.stubEnv("DATA_DIR", path.join(temporary, "data")); vi.stubEnv("BACKUP_DIR", path.join(temporary, "backups")); vi.stubEnv("SESSION_SECRET", "test-secret-generated-for-api-suite-0123456789"); vi.stubEnv("APP_ORIGIN", origin);
  vi.resetModules();
  const data = await import("@/lib/data"); store = data.store;
  auth = await import("@/lib/server/auth"); ({ handleApi } = await import("@/lib/server/api"));
  await store.initialize();
  const passwordHash = await auth.hashPassword(password); const now = new Date().toISOString();
  seed = { guests: Array.from({ length: 6 }, (_, index) => ({ id: `G-${index}`, name: `Fictional Guest ${index}`, aliases: ["Family Example"], phone: "0700000000", tableId: "T-1", partySize: index === 0 ? 4 : 1, category: "Friends", vip: index === 0, notes: "Welcome warmly", active: true, createdAt: now, updatedAt: now })), tables: [{ id: "T-1", number: "1", name: "Garden", capacity: 20, location: "East terrace", notes: "", active: true }], users: [{ id: "U-admin", username: "admin", name: "Admin Example", role: "admin", entrance: "Main entrance", passwordHash, active: true, createdAt: now, sessionVersion: 0 }, { id: "U-usher", username: "usher", name: "Usher Example", role: "usher", entrance: "Garden entrance", passwordHash, active: true, createdAt: now, sessionVersion: 0 }], checkins: [], audit: [], settings: data.SettingsSchema.parse({}) };
});
beforeEach(async () => {
  await store.transact({ id: "SYSTEM" }, "TEST_RESET", "test", "fixture", (db) => Object.assign(db, structuredClone(seed)), { allowSystem: true });
});
afterAll(async () => {
  await store?.close(); vi.unstubAllEnvs();
  if (temporary) {
    const target = path.resolve(temporary);
    if (path.dirname(target) !== path.resolve(os.tmpdir()) || !path.basename(target).startsWith("wedding-api-")) throw new Error("Refusing to remove a directory outside this test's temporary workspace.");
    await rm(target, { recursive: true, force: true });
  }
});

describe("authenticated route integration", () => {
  it("issues an HttpOnly signed cookie, rejects tampering and expiration, and audits login", async () => {
    const response = await call("auth/login", "POST", { username: "ADMIN", password });
    expect(response.status).toBe(200); expect(response.headers.get("set-cookie")).toContain("HttpOnly"); expect(response.headers.get("set-cookie")).toContain("SameSite=Lax");
    const payload = await response.json(); expect(payload.data.passwordHash).toBeUndefined();
    const cookie = response.headers.get("set-cookie")!.split(";")[0];
    expect((await call("auth/me", "GET", undefined, cookie)).status).toBe(200);
    expect((await call("auth/me", "GET", undefined, cookie + "tampered")).status).toBe(401);
    expect(auth.verifySession(auth.signSession(seed.users[0], Date.now() - 13 * 60 * 60 * 1000))).toBeNull();
    expect((await store.read()).audit.some((entry) => entry.action === "LOGIN_SUCCESS")).toBe(true);
  });

  it("rejects unauthenticated, inactive, wrong-role and cross-origin requests", async () => {
    expect((await call("sync/bootstrap")).status).toBe(401);
    const cookie = await login("usher"); expect((await call("admin/overview", "GET", undefined, cookie)).status).toBe(403);
    const csrf = await handleApi(new Request(`${origin}/api/checkins`, { method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json", Origin: "https://untrusted.example" }, body: "{}" })); expect(csrf.status).toBe(403);
    await store.transact({ id: "U-admin" }, "USER_EDITED", "user", "U-usher", (db) => { db.users[1].active = false; });
    expect((await call("auth/login", "POST", { username: "usher", password })).status).toBe(401);
  });

  it("sanitizes lookup data according to usher visibility settings", async () => {
    await store.transact({ id: "U-admin" }, "SETTINGS_CHANGED", "settings", "event", (db) => { db.settings.showPhoneToUshers = false; db.settings.showNotes = false; });
    const cookie = await login("usher"); const response = await call("sync/bootstrap", "GET", undefined, cookie); const { data } = await response.json();
    expect(data.guests).toHaveLength(6); expect(data.guests[0].table.number).toBe("1"); expect(data.guests[0].phone).toBe(""); expect(data.guests[0].notes).toBe(""); expect(data.users).toBeUndefined(); expect(data.audit).toBeUndefined(); expect(data.user.passwordHash).toBeUndefined(); expect(data.sessionExpiresAt).toMatch(/Z$/);
    const unchanged = await call(`sync/changes?version=${data.version}`, "GET", undefined, cookie); expect((await unchanged.json()).data.unchanged).toBe(true);
  });

  it("refreshes another account's cached version with a sanitized directory before allowing unchanged responses", async () => {
    await store.transact({ id: "U-admin" }, "SETTINGS_CHANGED", "settings", "event", (db) => {
      db.settings.showPhoneToUshers = false; db.settings.showNotes = false; db.guests[5].active = false;
    });
    // Issue both cookies without changing the dataset between requests, so this
    // proves identity isolation rather than relying on a login audit/version bump.
    const adminCookie = `${auth.SESSION_COOKIE}=${auth.signSession(seed.users[0])}`;
    const usherCookie = `${auth.SESSION_COOKIE}=${auth.signSession(seed.users[1])}`;
    const adminResponse = await call("sync/bootstrap", "GET", undefined, adminCookie);
    expect(adminResponse.status).toBe(200);
    const admin = (await adminResponse.json()).data;
    expect(admin.guests).toHaveLength(6); expect(admin.guests[0].phone).toBe("0700000000"); expect(admin.guests[0].notes).toBe("Welcome warmly");

    const switchedResponse = await call(`sync/changes?version=${admin.version}`, "GET", undefined, usherCookie);
    expect(switchedResponse.status).toBe(200);
    const switched = (await switchedResponse.json()).data;
    expect(switched.unchanged).toBeUndefined(); expect(switched.version).not.toBe(admin.version);
    expect(switched.user.id).toBe("U-usher"); expect(switched.user.role).toBe("usher"); expect(switched.guests).toHaveLength(5);
    expect(switched.guests[0].phone).toBe(""); expect(switched.guests[0].notes).toBe(""); expect(switched.settings.backupRetentionCount).toBeUndefined();

    const unchangedResponse = await call(`sync/changes?version=${switched.version}`, "GET", undefined, usherCookie);
    expect(unchangedResponse.status).toBe(200);
    const unchanged = (await unchangedResponse.json()).data;
    expect(unchanged.unchanged).toBe(true); expect(unchanged.version).toBe(switched.version); expect(unchanged.guests).toBeUndefined();
  });

  it("supports partial arrivals, retry idempotency, and audited reversal", async () => {
    const cookie = await login("admin"); const operation = { guestId: "G-0", partyCheckedIn: 2, clientOperationId: "OP-partial", expectedArrived: 0 };
    const first = await call("checkins", "POST", operation, cookie); expect(first.status).toBe(200); const result = (await first.json()).data; expect(result.state.arrived).toBe(2);
    const replay = await call("sync/checkins", "POST", operation, cookie); expect((await replay.json()).data.idempotent).toBe(true);
    expect((await call("checkins", "POST", { ...operation, partyCheckedIn: 3, expectedArrived: 2, clientOperationId: "OP-over" }, cookie)).status).toBe(409);
    const reverse = await call(`checkins/${result.event.id}/reverse`, "POST", { reason: "Test invitation reset" }, cookie); expect(reverse.status).toBe(200); expect((await reverse.json()).data.state.arrived).toBe(0);
    const db = await store.read(); expect(db.checkins).toHaveLength(2); expect(db.audit.some((entry) => entry.action.includes("REVER"))).toBe(true);
  });

  it("preserves concurrent different guests and accepts only one same-guest arrival", async () => {
    const cookie = await login("usher");
    const results = await Promise.all([1, 2, 3, 4].map((index) => call("checkins", "POST", { guestId: `G-${index}`, partyCheckedIn: 1, clientOperationId: `OP-concurrent-${index}`, expectedArrived: 0 }, cookie)));
    expect(results.every((result) => result.status === 200)).toBe(true);
    const duplicate = await Promise.all([1, 2].map((index) => call("checkins", "POST", { guestId: "G-5", partyCheckedIn: 1, clientOperationId: `OP-same-${index}`, expectedArrived: 0 }, cookie)));
    expect(duplicate.map((result) => result.status).sort()).toEqual([200, 409]); expect((await store.read()).checkins).toHaveLength(5);
  });

  it("protects the final admin and invalidates a reset user's cookie", async () => {
    const adminCookie = await login(); const usherCookie = await login("usher");
    expect((await call("admin/users/U-admin", "PATCH", { active: false }, adminCookie)).status).toBe(400);
    const changed = await call("admin/users/U-usher", "PATCH", { password: "New-Reception-Secret-2026" }, adminCookie); expect(changed.status).toBe(200); expect((await changed.json()).data.passwordHash).toBeUndefined();
    expect((await call("auth/me", "GET", undefined, usherCookie)).status).toBe(401);
  });

  it("changes only supplied PATCH fields without resetting defaults", async () => {
    const cookie = await login();
    const response = await call("admin/guests/G-0", "PATCH", { name: "Updated fictional invitation" }, cookie);
    expect(response.status).toBe(200);
    const guest = (await store.read()).guests[0];
    expect(guest.vip).toBe(true); expect(guest.aliases).toEqual(["Family Example"]); expect(guest.notes).toBe("Welcome warmly"); expect(guest.phone).toBe("0700000000");
  });

  it("maps CSV columns, validates every row, imports atomically with a backup and exports safely", async () => {
    const cookie = await login(); const form = new FormData(); form.append("file", new File(['Full name,Seating,Party,Aliases,Notes\r\n"=HYPERLINK(test)",1,2,"Example family; Dr Example","A note, with punctuation"'], "guests.csv", { type: "text/csv" }));
    form.append("mapping", JSON.stringify({ name: "Full name", tableId: "Seating", partySize: "Party", aliases: "Aliases", notes: "Notes" }));
    const preview = await call("admin/import/preview", "POST", form, cookie); expect(preview.status).toBe(200); const { data } = await preview.json(); expect(data.errors).toEqual([]); expect(data.rows[0].aliases).toHaveLength(2);
    const applied = await call("admin/import/apply", "POST", { rows: data.rows }, cookie); expect(applied.status).toBe(200); expect((await applied.json()).data.imported).toBe(1);
    expect((await store.listBackups()).some((backup) => backup.label.includes("import"))).toBe(true);
    const before = (await store.read()).guests.length;
    const invalid = await call("admin/import/apply", "POST", { rows: [{ ...data.rows[0], id: "G-fresh" }, { ...data.rows[0], id: "G-invalid", tableId: "T-missing" }] }, cookie); expect(invalid.status).toBe(422); expect((await store.read()).guests).toHaveLength(before);
    const exported = await call("admin/export/guests?format=csv", "GET", undefined, cookie); expect(exported.headers.get("content-disposition")).toContain(".csv"); expect(await exported.text()).toContain("'=HYPERLINK");
  });

  it("reads Excel workbooks and rejects formulas with actionable validation", async () => {
    const cookie = await login(); const workbook = new ExcelJS.Workbook(); const sheet = workbook.addWorksheet("Guests"); sheet.addRow(["Name", "Table", "Party Size"]); sheet.addRow(["Fictional Excel Guest", "1", 2]);
    let bytes = await workbook.xlsx.writeBuffer(); let form = new FormData(); form.append("file", new File([new Uint8Array(bytes)], "guest.xlsx"));
    const preview = await call("admin/import/preview", "POST", form, cookie); expect(preview.status).toBe(200); expect((await preview.json()).data.validCount).toBe(1);
    sheet.getCell("A2").value = { formula: "1+1", result: 2 }; bytes = await workbook.xlsx.writeBuffer(); form = new FormData(); form.append("file", new File([new Uint8Array(bytes)], "guest.xlsx")); expect((await call("admin/import/preview", "POST", form, cookie)).status).toBe(400);
  });

  it("creates, downloads and restores a verified snapshot with session revocation", async () => {
    const cookie = await login(); const backup = await call("admin/backups", "POST", undefined, cookie); expect(backup.status).toBe(201); const { data } = await backup.json();
    const download = await call(`admin/backups/${data.id}/download`, "GET", undefined, cookie); expect(download.status).toBe(200); expect((await download.json()).guests).toHaveLength(6);
    expect((await call("admin/guests/G-1", "PATCH", { name: "Changed fictional name" }, cookie)).status).toBe(200);
    expect((await call(`admin/backups/${data.id}/restore`, "POST", undefined, cookie)).status).toBe(200); expect((await store.read()).guests[1].name).toBe("Fictional Guest 1"); expect((await call("auth/me", "GET", undefined, cookie)).status).toBe(401);
    expect((await store.listBackups()).some((item) => item.label === "pre-restore")).toBe(true);
  });

  it("protects every administration surface before reading or processing input", async () => {
    const usherCookie = `${auth.SESSION_COOKIE}=${auth.signSession(seed.users[1])}`;
    const routes = ["admin/overview", "admin/guests", "admin/tables", "admin/users", "admin/checkins", "admin/settings", "admin/audit", "admin/system", "admin/backups", "admin/backups/not-a-backup/download", "admin/export/guests", "admin/export/checkins", "admin/export/audit"];
    for (const route of routes) {
      expect((await call(route)).status, route).toBe(401);
      expect((await call(route, "GET", undefined, usherCookie)).status, route).toBe(403);
    }
    for (const route of ["admin/guests", "admin/tables", "admin/users", "admin/import/preview", "admin/import/apply", "admin/backups", "admin/backups/not-a-backup/restore"]) expect((await call(route, "POST", {}, usherCookie)).status, route).toBe(403);
  });

  it("allows repeated logout to clear revoked or expired cookies while rejecting cross-site logout", async () => {
    const cookie = `${auth.SESSION_COOKIE}=${auth.signSession(seed.users[0])}`;
    const first = await call("auth/logout", "POST", undefined, cookie); expect(first.status).toBe(200); expect(first.headers.get("set-cookie")).toContain("Max-Age=0");
    expect((await call("auth/me", "GET", undefined, cookie)).status).toBe(401);
    expect((await call("auth/logout", "POST", undefined, cookie)).status).toBe(200);
    expect((await call("auth/logout", "POST")).status).toBe(200);
    expect((await handleApi(new Request(`${origin}/api/auth/logout`, { method: "POST", headers: { Cookie: cookie, Origin: "https://untrusted.example" } }))).status).toBe(403);
  });

  it("rejects inactive table assignment and deactivation of an allocated table", async () => {
    const cookie = `${auth.SESSION_COOKIE}=${auth.signSession(seed.users[0])}`;
    await store.transact({ id: "U-admin" }, "TABLE_CREATED", "table", "T-closed", (db) => db.tables.push({ ...seed.tables[0], id: "T-closed", number: "Closed", active: false }));
    expect((await call("admin/guests/G-0", "PATCH", { tableId: "T-closed" }, cookie)).status).toBe(400);
    expect((await call("admin/tables/T-1", "PATCH", { active: false }, cookie)).status).toBe(400);
    expect((await store.read()).tables[0].active).toBe(true);
  });

  it("bounds a multipart stream without trusting Content-Length", async () => {
    const cookie = `${auth.SESSION_COOKIE}=${auth.signSession(seed.users[0])}`;
    let remaining = 20; let cancelled = false;
    const body = new ReadableStream<Uint8Array>({ pull(controller) { if (remaining-- > 0) controller.enqueue(new Uint8Array(1024 * 1024)); else controller.close(); }, cancel() { cancelled = true; } });
    const response = await handleApi(new Request(`${origin}/api/admin/import/preview`, { method: "POST", headers: { Cookie: cookie, Origin: origin, "Content-Type": "multipart/form-data; boundary=testing" }, body, duplex: "half" } as RequestInit & { duplex: "half" }));
    expect(response.status).toBe(413); expect(cancelled).toBe(true); expect((await store.read()).guests).toHaveLength(seed.guests.length);
  });

  it("rejects a compressed workbook bomb and forged expanded sizes before Excel parsing", async () => {
    const cookie = `${auth.SESSION_COOKIE}=${auth.signSession(seed.users[0])}`;
    const workbook = new ExcelJS.Workbook(); const sheet = workbook.addWorksheet("Guests"); sheet.addRow(["Name", "Table"]); sheet.addRow(["A".repeat(2 * 1024 * 1024), "1"]);
    let bytes = Buffer.from(await workbook.xlsx.writeBuffer()); let form = new FormData(); form.append("file", new File([new Uint8Array(bytes)], "compressed.xlsx"));
    const bomb = await call("admin/import/preview", "POST", form, cookie); expect(bomb.status).toBe(413); expect((await bomb.json()).code).toBe("WORKBOOK_TOO_LARGE");
    sheet.getCell("A2").value = "Fictional valid name"; bytes = Buffer.from(await workbook.xlsx.writeBuffer());
    const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06])); const central = bytes.readUInt32LE(end + 16); bytes.writeUInt32LE(1, central + 24);
    form = new FormData(); form.append("file", new File([new Uint8Array(bytes)], "forged.xlsx"));
    const forged = await call("admin/import/preview", "POST", form, cookie); expect(forged.status).toBe(400); expect((await forged.json()).code).toBe("INVALID_WORKBOOK_ARCHIVE");
  });

  it("requires a fixed secure production origin and explicit trusted proxy configuration", () => {
    const previousMode = process.env.NODE_ENV || "test";
    try {
      vi.stubEnv("NODE_ENV", "production"); vi.stubEnv("APP_ORIGIN", "https://reception.example.com"); expect(() => auth.assertSessionConfiguration()).not.toThrow(); expect(auth.sessionCookie("test")).toContain("Secure");
      vi.stubEnv("APP_ORIGIN", "http://localhost:3000"); expect(() => auth.assertSessionConfiguration()).not.toThrow();
      vi.stubEnv("APP_ORIGIN", "http://reception.example.com"); expect(() => auth.assertSessionConfiguration()).toThrow("HTTPS");
      vi.stubEnv("APP_ORIGIN", ""); expect(() => auth.assertSessionConfiguration()).toThrow("APP_ORIGIN");
      vi.stubEnv("APP_ORIGIN", "https://reception.example.com/path"); expect(() => auth.assertSessionConfiguration()).toThrow("exact");
      const request = new Request(origin, { headers: { "X-Real-IP": "203.0.113.4" } });
      vi.stubEnv("TRUST_PROXY", "false"); expect(auth.clientAddress(request)).toBe("local");
      vi.stubEnv("TRUST_PROXY", "true"); expect(auth.clientAddress(request)).toBe("203.0.113.4"); expect(auth.clientAddress(new Request(origin, { headers: { "X-Real-IP": "spoofed, another" } }))).toBe("local");
      auth.rateLimit("security-test-limit", 2); auth.rateLimit("security-test-limit", 2); expect(() => auth.rateLimit("security-test-limit", 2)).toThrow("Too many attempts");
    } finally { vi.stubEnv("NODE_ENV", previousMode); vi.stubEnv("APP_ORIGIN", origin); vi.stubEnv("TRUST_PROXY", "false"); }
  });
});
