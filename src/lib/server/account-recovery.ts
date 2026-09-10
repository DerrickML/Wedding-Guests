import { randomInt, randomUUID, timingSafeEqual, createHash } from 'node:crypto';
import { after } from 'next/server';
import { z } from 'zod';
import { store, DataError, EmailSchema, type User } from '@/lib/data';
import { accountCodeHash, actorFor, clientAddress, hashPassword, rateLimit, verifyPassword } from './auth';
import { assertMailConfiguration, sendAccountCode } from './mail';

export const PasswordSchema = z.string().min(12, 'Use at least 12 characters for passwords.').max(72, 'Use at most 72 characters.').refine(value => Buffer.byteLength(value, 'utf8') <= 72, 'Password must be at most 72 UTF-8 bytes.');
const RequestSchema = z.object({ email: EmailSchema }).strict();
const CodeSchema = z.string().trim().regex(/^\d{6}$/, 'Enter the six-digit code from your email.');
const ResetSchema = RequestSchema.extend({ code: CodeSchema, password: PasswordSchema });
const EmailRequestSchema = RequestSchema.extend({ password: z.string().min(1).max(128) });
const EmailConfirmSchema = RequestSchema.extend({ code: CodeSchema });
const CODE_LIFETIME = 10 * 60_000;
type Purpose = 'password-reset' | 'email-change';
type Code = NonNullable<User['passwordReset']>;
type Delivery = { userId: string; challengeId: string; to: string; name: string; code: string; purpose: Purpose };
const system = (request: Request) => ({ id: 'SYSTEM', ipAddress: clientAddress(request) });
const fieldFor = (purpose: Purpose) => purpose === 'password-reset' ? 'passwordReset' : 'emailChange';
const fingerprint = (value: string) => createHash('sha256').update(value).digest('hex');
const receipt = (message: string) => ({ message, retryAfterSeconds: 60, expiresInSeconds: 600 });

function limitRequest(request: Request, purpose: Purpose, identifier: string) {
  rateLimit(`${purpose}:request-ip:${clientAddress(request)}`, 30, 15 * 60_000);
  rateLimit(`${purpose}:request-account:${fingerprint(identifier)}`, 5, 60 * 60_000);
  rateLimit(`${purpose}:cooldown:${fingerprint(identifier)}`, 1, 60_000);
}
function limitConfirm(request: Request, purpose: Purpose, identifier: string) {
  rateLimit(`${purpose}:confirm-ip:${clientAddress(request)}`, 60, 15 * 60_000);
  rateLimit(`${purpose}:confirm-account:${fingerprint(identifier)}`, 15, 15 * 60_000);
}
function challenge(user: User, email: string, purpose: Purpose) {
  const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
  const id = randomUUID(); const now = Date.now();
  const value: Code = { id, hash: accountCodeHash(purpose, id, code), email, sentAt: new Date(now).toISOString(), expiresAt: new Date(now + CODE_LIFETIME).toISOString(), attempts: 0, sessionVersion: user.sessionVersion };
  return { value, delivery: { userId: user.id, challengeId: id, to: email, name: user.name, code, purpose } satisfies Delivery };
}
function matches(user: User, value: Code | undefined, email: string, code: string, purpose: Purpose) {
  if (!value || !user.active || value.email !== email || value.sessionVersion !== user.sessionVersion || Date.parse(value.expiresAt) <= Date.now() || value.attempts >= 5) return false;
  value.attempts += 1;
  return timingSafeEqual(Buffer.from(value.hash, 'hex'), Buffer.from(accountCodeHash(purpose, value.id, code), 'hex'));
}
function invalidCode() { return new DataError('INVALID_CODE', 'This code is incorrect, expired, or has been used. Check your latest email or request a new code.', 400); }

// SMTP happens after the generic response so mailbox existence and provider
// latency cannot be inferred from the request duration. No secrets enter logs.
function deliverLater(delivery: Delivery | null) {
  after(async () => {
    if (!delivery) return;
    const field = fieldFor(delivery.purpose);
    try {
      const current = (await store.read()).users.find(user => user.id === delivery.userId);
      if (!current?.active || current[field]?.id !== delivery.challengeId || current[field]?.sessionVersion !== current.sessionVersion) return;
      await sendAccountCode({ to: delivery.to, name: delivery.name, code: delivery.code, purpose: delivery.purpose });
    } catch {
      console.error(JSON.stringify({ event: 'account_email_delivery_failed', purpose: delivery.purpose }));
      try {
        await store.transact({ id: 'SYSTEM' }, 'ACCOUNT_EMAIL_DELIVERY_FAILED', 'user', delivery.userId, db => {
          const user = db.users.find(item => item.id === delivery.userId);
          if (user?.[field]?.id === delivery.challengeId) delete user[field];
        }, { allowSystem: true });
      } catch { console.error(JSON.stringify({ event: 'account_email_cleanup_failed' })); }
    }
  });
}

export async function requestPasswordReset(request: Request, body: unknown) {
  const { email } = RequestSchema.parse(body);
  assertMailConfiguration(); limitRequest(request, 'password-reset', email);
  const delivery = await store.transact(system(request), 'PASSWORD_RESET_REQUESTED', 'account', '', db => {
    const user = db.users.find(item => item.active && item.email === email);
    if (!user || (user.passwordReset && Date.parse(user.passwordReset.sentAt) > Date.now() - 60_000)) return null;
    const created = challenge(user, email, 'password-reset'); user.passwordReset = created.value; return created.delivery;
  }, { allowSystem: true });
  deliverLater(delivery);
  return receipt('If an active account uses this email, a code is on its way. Check your inbox and spam folder.');
}

export async function confirmPasswordReset(request: Request, body: unknown) {
  const input = ResetSchema.parse(body); limitConfirm(request, 'password-reset', input.email);
  // Keep the expensive bcrypt work out of the datastore lock and identical for
  // known and unknown accounts; check and consume the code under the lock.
  const passwordHash = await hashPassword(input.password);
  const metadata = { outcome: 'rejected' };
  const username = await store.transact(system(request), 'PASSWORD_RESET_ATTEMPT', 'account', '', db => {
    const user = db.users.find(item => item.email === input.email);
    if (!user || !matches(user, user.passwordReset, input.email, input.code, 'password-reset')) return null;
    user.passwordHash = passwordHash; user.sessionVersion += 1;
    delete user.passwordReset; delete user.emailChange; metadata.outcome = 'completed';
    return user.username;
  }, { allowSystem: true, metadata });
  if (!username) throw invalidCode();
  return { reset: true, username };
}

export async function requestEmailChange(request: Request, user: User, body: unknown) {
  const input = EmailRequestSchema.parse(body);
  assertMailConfiguration();
  rateLimit(`email-change:password:${user.id}`, 10, 15 * 60_000);
  if (!await verifyPassword(input.password, user.passwordHash)) throw new DataError('INVALID_PASSWORD', 'Your current password is incorrect.', 400);
  limitRequest(request, 'email-change', user.id);
  const delivery = await store.transact(actorFor(user, request), 'EMAIL_CHANGE_REQUESTED', 'user', user.id, db => {
    const current = db.users.find(item => item.id === user.id)!;
    if (current.passwordHash !== user.passwordHash) throw new DataError('ACCOUNT_CHANGED', 'Your account changed. Sign in again to continue.', 401);
    if (current.email === input.email) throw new DataError('EMAIL_UNCHANGED', 'This is already your registered email. Enter a different address.');
    if (db.users.some(item => item.id !== user.id && item.email === input.email)) throw new DataError('EMAIL_UNAVAILABLE', 'This email cannot be used. Choose another address or contact your administrator.');
    if (current.emailChange && Date.parse(current.emailChange.sentAt) > Date.now() - 60_000) throw new DataError('RATE_LIMITED', 'Please wait a minute before requesting another code.', 429);
    const created = challenge(current, input.email, 'email-change'); current.emailChange = created.value; return created.delivery;
  });
  deliverLater(delivery);
  return receipt('A verification code is on its way to your new email. Your current email will stay in place until you verify it.');
}

export async function confirmEmailChange(request: Request, user: User, body: unknown) {
  const input = EmailConfirmSchema.parse(body); limitConfirm(request, 'email-change', user.id);
  const metadata = { outcome: 'rejected' };
  const result = await store.transact(actorFor(user, request), 'EMAIL_CHANGE_ATTEMPT', 'user', user.id, db => {
    const current = db.users.find(item => item.id === user.id)!;
    if (!matches(current, current.emailChange, input.email, input.code, 'email-change')) return { status: 'invalid' as const };
    if (db.users.some(item => item.id !== user.id && item.email === input.email)) { delete current.emailChange; return { status: 'unavailable' as const }; }
    current.email = input.email; current.sessionVersion += 1;
    delete current.passwordReset; delete current.emailChange; metadata.outcome = 'completed';
    return { status: 'ok' as const, user: current };
  }, { metadata });
  if (result.status === 'invalid') throw invalidCode();
  if (result.status === 'unavailable') throw new DataError('EMAIL_UNAVAILABLE', 'This email cannot be used. Choose another address or contact your administrator.');
  return result.user;
}
