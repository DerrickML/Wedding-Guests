import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Database, JsonStore } from '@/lib/data';

const mail = vi.hoisted(() => ({ send: vi.fn(), configure: vi.fn(), tasks: [] as Array<() => Promise<void>> }));
vi.mock('@/lib/server/mail', () => ({ sendAccountCode: mail.send, assertMailConfiguration: mail.configure }));
vi.mock('next/server', () => ({ after: (task: () => Promise<void>) => { mail.tasks.push(task); } }));
let store: JsonStore; let api: typeof import('@/lib/server/api').handleApi;
let auth: typeof import('@/lib/server/auth'); let seed: Database; let temporary: string; let index = 0;
const origin = 'http://localhost:3000'; const password = 'Original-Account-2026!'; const replacement = 'New-Reception-Password-2026!';
const call = (route: string, body?: unknown, cookie?: string, method = 'POST') => api(new Request(`${origin}/api/${route}`, { method, headers: { Origin: origin, 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }));
const cookie = (user = seed.users[1]) => `${auth.SESSION_COOKIE}=${auth.signSession(user)}`;
const email = () => seed.users[1].email!;
const finishMail = async () => { for (const task of mail.tasks.splice(0)) await task(); };
const code = () => String(mail.send.mock.calls.at(-1)![0].code);
async function requestReset() { expect((await call('auth/password-reset/request', { email: email() })).status).toBe(200); await finishMail(); return code(); }
const reset = (value: string, target = email()) => call('auth/password-reset/confirm', { email: target, code: value, password: replacement });

beforeAll(async () => {
  temporary = await mkdtemp(path.join(os.tmpdir(), 'wedding-recovery-'));
  vi.stubEnv('DATA_DIR', path.join(temporary, 'data')); vi.stubEnv('BACKUP_DIR', path.join(temporary, 'backups'));
  vi.stubEnv('SESSION_SECRET', 'account-recovery-tests-secret-over-32-characters'); vi.stubEnv('APP_ORIGIN', origin); vi.resetModules();
  const data = await import('@/lib/data'); store = data.store; auth = await import('@/lib/server/auth'); api = (await import('@/lib/server/api')).handleApi;
  await store.initialize(); const hash = await auth.hashPassword(password);
  seed = data.emptyDatabase(); seed.settings.backupIntervalMinutes = 1440;
  seed.users = ['admin', 'usher'].map(role => ({ id: `USR-${role}`, username: role, name: role, role: role as 'admin' | 'usher', passwordHash: hash, entrance: 'Main', active: true, createdAt: new Date().toISOString(), sessionVersion: 0 }));
});
beforeEach(async () => {
  vi.restoreAllMocks(); mail.send.mockReset().mockResolvedValue(undefined); mail.configure.mockReset(); mail.tasks.length = 0;
  index += 1; seed.users[0].email = `admin${index}@example.test`; seed.users[1].email = `usher${index}@example.test`; seed.users[1].id = `USR-usher-${index}`;
  await store.transact({ id: 'SYSTEM' }, 'TEST_RESET', 'test', '', db => Object.assign(db, structuredClone(seed)), { allowSystem: true });
});
afterAll(async () => {
  await store?.close(); vi.unstubAllEnvs();
  const target = path.resolve(temporary);
  if (path.dirname(target) !== path.resolve(os.tmpdir()) || !path.basename(target).startsWith('wedding-recovery-')) throw new Error('Unexpected test directory.');
  await rm(target, { recursive: true, force: true });
});

describe('email OTP account recovery', () => {
  it('normalizes unique registered emails while accepting legacy accounts without email', async () => {
    const { UserSchema, DatabaseSchema } = await import('@/lib/data');
    expect(UserSchema.parse({ ...seed.users[1], email: ' Person@Example.test ' }).email).toBe('person@example.test');
    expect(UserSchema.safeParse({ ...seed.users[1], email: undefined }).success).toBe(true);
    const duplicate = structuredClone(seed); duplicate.users[1].email = duplicate.users[0].email?.toUpperCase();
    expect(DatabaseSchema.safeParse(duplicate).success).toBe(false);
  });
  it('returns identical receipts for existing, inactive and unknown addresses without exposing a code', async () => {
    await store.transact({ id: 'SYSTEM' }, 'TEST', 'test', '', db => { db.users.push({ ...seed.users[1], id: 'USR-inactive', username: 'inactive', email: 'inactive@example.test', active: false }); }, { allowSystem: true });
    const found = await call('auth/password-reset/request', { email: email().toUpperCase() });
    const missing = await call('auth/password-reset/request', { email: 'unknown@example.test' });
    const inactive = await call('auth/password-reset/request', { email: 'inactive@example.test' });
    expect(found.status).toBe(200); expect(await found.json()).toEqual(await missing.json());
    expect(await inactive.json()).toMatchObject({ data: { retryAfterSeconds: 60, expiresInSeconds: 600 } });
    expect(mail.send).not.toHaveBeenCalled(); await finishMail(); expect(mail.send).toHaveBeenCalledTimes(1);
    const current = (await store.read()).users[1]; expect(current.passwordReset?.hash).toHaveLength(64); expect(current.passwordReset).not.toHaveProperty('code');
    const response = await call('admin/users', undefined, cookie(seed.users[0]), 'GET'); const serialized = JSON.stringify(await response.json());
    expect(serialized).not.toContain('passwordReset'); expect(serialized).not.toContain('passwordHash'); expect(serialized).not.toContain('sessionVersion');
  });
  it('persists wrong attempts, consumes the correct code, replaces the password and revokes old sessions', async () => {
    const originalCookie = cookie(); const otp = await requestReset();
    const wrong = otp === '000000' ? '111111' : '000000'; expect((await reset(wrong)).status).toBe(400);
    expect((await store.read()).users[1].passwordReset?.attempts).toBe(1);
    const response = await reset(otp); expect(response.status).toBe(200); expect(await response.json()).toMatchObject({ data: { reset: true, username: 'usher' } });
    expect((await call('auth/me', undefined, originalCookie, 'GET')).status).toBe(401);
    expect((await call('auth/login', { username: 'usher', password })).status).toBe(401);
    expect((await call('auth/login', { username: 'usher', password: replacement })).status).toBe(200);
    expect((await reset(otp)).status).toBe(400);
    const db = await store.read(); expect(db.users[1].passwordReset).toBeUndefined();
    expect(db.audit.some(item => item.action === 'PASSWORD_RESET_ATTEMPT' && item.metadata.outcome === 'completed')).toBe(true);
    expect(JSON.stringify(db.audit)).not.toContain(replacement);
  });
  it('locks a code after five wrong guesses even if the correct code is later supplied', async () => {
    const otp = await requestReset(); const wrong = otp === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i += 1) expect((await reset(wrong)).status).toBe(400);
    expect((await store.read()).users[1].passwordReset?.attempts).toBe(5); expect((await reset(otp)).status).toBe(400);
    expect(await auth.verifyPassword(password, (await store.read()).users[1].passwordHash)).toBe(true);
  });
  it('rejects expired codes and codes for a different account', async () => {
    const otp = await requestReset(); expect((await reset(otp, seed.users[0].email!)).status).toBe(400);
    await store.transact({ id: 'SYSTEM' }, 'TEST_EXPIRE', 'test', '', db => { db.users[1].passwordReset!.expiresAt = new Date(Date.now() - 1).toISOString(); }, { allowSystem: true });
    expect((await reset(otp)).status).toBe(400);
  });
  it('limits resends and invalidates the previous code when a replacement is issued', async () => {
    const original = await requestReset(); expect((await call('auth/password-reset/request', { email: email() })).status).toBe(429);
    const now = Date.now(); vi.spyOn(Date, 'now').mockReturnValue(now + 61_000);
    const latest = await requestReset(); expect((await reset(original)).status).toBe(400); expect((await reset(latest)).status).toBe(200);
  });
  it('allows exactly one concurrent reset to consume the same code', async () => {
    const otp = await requestReset(); const responses = await Promise.all([reset(otp), reset(otp)]);
    expect(responses.map(item => item.status).sort()).toEqual([200, 400]);
  });
  it('rejects weak passwords before consuming a valid code', async () => {
    const otp = await requestReset(); expect((await call('auth/password-reset/confirm', { email: email(), code: otp, password: 'short' })).status).toBe(422);
    expect((await reset(otp)).status).toBe(200);
  });
  it('rejects cross-origin and unauthenticated email-change requests', async () => {
    const response = await api(new Request(`${origin}/api/auth/password-reset/request`, { method: 'POST', headers: { Origin: 'https://foreign.test', 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email() }) }));
    expect(response.status).toBe(403);
    expect((await call('auth/email-change/request', { email: 'new@example.test', password })).status).toBe(401);
  });
  it('provides a consistent configuration error before looking up an email', async () => {
    const { DataError } = await import('@/lib/data'); mail.configure.mockImplementation(() => { throw new DataError('MAIL_NOT_CONFIGURED', 'Email verification is unavailable.', 503); });
    const known = await call('auth/password-reset/request', { email: email() }); const unknown = await call('auth/password-reset/request', { email: 'nobody@example.test' });
    expect(known.status).toBe(503); expect(await known.json()).toEqual(await unknown.json()); expect(mail.tasks).toHaveLength(0);
  });
  it('cleans up failed deliveries without leaking SMTP credentials or codes', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {}); mail.send.mockRejectedValue(new Error('smtp-secret-provider-details'));
    expect((await call('auth/password-reset/request', { email: email() })).status).toBe(200); await finishMail();
    expect((await store.read()).users[1].passwordReset).toBeUndefined(); expect(JSON.stringify(log.mock.calls)).not.toContain('smtp-secret-provider-details');
  });
  it('requires the current password before issuing an email-change code', async () => {
    expect((await call('auth/email-change/request', { email: 'new@example.test', password: 'incorrect' }, cookie())).status).toBe(400);
    expect(mail.tasks).toHaveLength(0); expect((await store.read()).users[1].emailChange).toBeUndefined();
  });
  it('changes email only after verification and refreshes this session while revoking the old one', async () => {
    const originalCookie = cookie(); const previous = email(); const target = `new${index}@example.test`;
    await requestReset(); mail.send.mockClear();
    expect((await call('auth/email-change/request', { email: target.toUpperCase(), password }, originalCookie)).status).toBe(200);
    expect((await store.read()).users[1].email).toBe(previous); await finishMail(); const otp = code();
    expect(mail.send.mock.calls[0][0].purpose).toBe('email-change'); expect(mail.send.mock.calls[0][0].to).toBe(target);
    expect((await call('auth/email-change/confirm', { email: target, code: otp === '000000' ? '111111' : '000000' }, originalCookie)).status).toBe(400);
    expect((await store.read()).users[1].emailChange?.attempts).toBe(1);
    const response = await call('auth/email-change/confirm', { email: target, code: otp }, originalCookie); expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ data: { email: target } });
    const refreshed = response.headers.get('set-cookie')!.split(';')[0]; expect((await call('auth/me', undefined, refreshed, 'GET')).status).toBe(200);
    expect((await call('auth/me', undefined, originalCookie, 'GET')).status).toBe(401);
    const updated = (await store.read()).users[1]; expect(updated.passwordReset).toBeUndefined(); expect(updated.emailChange).toBeUndefined();
    expect((await call('auth/email-change/confirm', { email: target, code: otp }, refreshed)).status).toBe(400);
  });
  it('prevents taking an address that is registered before email confirmation', async () => {
    const target = `race${index}@example.test`; const activeCookie = cookie();
    expect((await call('auth/email-change/request', { email: target, password }, activeCookie)).status).toBe(200); await finishMail();
    await store.transact({ id: 'SYSTEM' }, 'TEST', 'test', '', db => { db.users[0].email = target; }, { allowSystem: true });
    expect((await call('auth/email-change/confirm', { email: target, code: code() }, activeCookie)).status).toBe(400);
    expect((await store.read()).users[1].email).toBe(email());
  });
  it('invalidates challenges after admin email edits and forbids secret-field injection', async () => {
    await requestReset(); const adminCookie = cookie(seed.users[0]);
    expect((await call(`admin/users/${seed.users[1].id}`, { passwordReset: (await store.read()).users[1].passwordReset }, adminCookie, 'PATCH')).status).toBe(422);
    expect((await call(`admin/users/${seed.users[1].id}`, { email: seed.users[0].email }, adminCookie, 'PATCH')).status).toBe(400);
    expect((await call(`admin/users/${seed.users[1].id}`, { email: `updated${index}@example.test` }, adminCookie, 'PATCH')).status).toBe(200);
    expect((await store.read()).users[1].passwordReset).toBeUndefined();
  });
  it('removes codes from restored backups so consumed codes cannot be revived', async () => {
    const otp = await requestReset(); const backup = await store.backup({ id: 'SYSTEM' }); expect((await reset(otp)).status).toBe(200);
    await store.restore({ id: 'SYSTEM' }, backup.id); expect((await store.read()).users[1].passwordReset).toBeUndefined(); expect((await reset(otp)).status).toBe(400);
  });
  it('keeps a legacy session valid when an administrator leaves its recovery email blank', async () => {
    await store.transact({ id: 'SYSTEM' }, 'TEST_LEGACY_USER', 'test', '', db => { delete db.users[1].email; }, { allowSystem: true });
    const originalCookie = cookie();
    expect((await call(`admin/users/${seed.users[1].id}`, { name: 'Updated welcome usher', email: '' }, cookie(seed.users[0]), 'PATCH')).status).toBe(200);
    expect((await call('auth/me', undefined, originalCookie, 'GET')).status).toBe(200);
    expect((await store.read()).users[1].sessionVersion).toBe(0);
  });
});
