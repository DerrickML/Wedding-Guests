import { test, expect, type Locator, type Page } from '@playwright/test';

// Email delivery is deliberately mocked only at the four new account endpoints.
// Actual authentication, permissions, bootstrap, and page rendering stay real.
// Server OTP validation, persistence, and session renewal have integration coverage.
test.use({ serviceWorkers: 'block' });

const password = process.env.E2E_PASSWORD || 'E2E-wedding-guest-2026!';
const resetPassword = 'A better welcome phrase 2026!';
const resetEmail = 'recovery.usher@example.test';
const receipt = {
  message: 'If an active account uses this email, a code is on its way. Check your inbox and spam folder.',
  retryAfterSeconds: 60,
  expiresInSeconds: 600,
};

async function login(page: Page, username: 'admin' | 'usher') {
  await page.goto('/login');
  await page.getByLabel('Username', { exact: true }).fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Open my reception desk' }).click();
  await expect(page).toHaveURL(username === 'admin' ? /\/admin$/ : /\/usher\/search$/);
}

async function pasteCode(input: Locator, text: string) {
  await input.evaluate((element, value) => {
    const clipboard = new DataTransfer();
    clipboard.setData('text/plain', value);
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true }));
  }, text);
}

async function expectNoOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
}

test('password recovery validates codes and passwords on a 390px phone, then returns to sign-in', async ({ page, context }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const requests: unknown[] = [];
  const confirmations: unknown[] = [];
  await page.route('**/api/auth/password-reset/request', async route => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({ json: { data: receipt } });
  });
  await page.route('**/api/auth/password-reset/confirm', async route => {
    const body = route.request().postDataJSON(); confirmations.push(body);
    if (body.code === '987654') { await route.fulfill({ status: 400, json: { error: 'This code is incorrect, expired, or has been used. Check your latest email or request a new code.', code: 'INVALID_CODE' } }); return; }
    await route.fulfill({ json: { data: { reset: true, username: 'recovered.usher' } } });
  });

  await page.goto('/login');
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  const email = page.getByLabel('Email address', { exact: true });
  await expect(email).toBeFocused();
  await email.fill('not-an-email');
  await page.getByRole('button', { name: 'Send a reset code' }).click();
  expect(await email.evaluate(element => (element as HTMLInputElement).validity.typeMismatch)).toBe(true);
  expect(requests).toEqual([]);

  await email.fill('Recovery.Usher@Example.test');
  await page.getByRole('button', { name: 'Send a reset code' }).click();
  await expect(page.getByRole('heading', { name: 'Check your inbox.' })).toBeVisible();
  expect(requests).toEqual([{ email: resetEmail }]);
  await expect(page.getByRole('button', { name: /^Resend in \d+s$/ })).toBeDisabled();
  const code = page.getByLabel('Email code', { exact: true });
  await expect(code).toHaveAttribute('inputmode', 'numeric');
  await expect(code).toHaveAttribute('autocomplete', 'one-time-code');
  await pasteCode(code, '123 456');
  await expect(code).toHaveValue('123456');

  const newPassword = page.getByLabel('New password', { exact: true });
  const confirmPassword = page.getByLabel('Confirm new password', { exact: true });
  await expect(newPassword).toHaveAttribute('minlength', '12');
  await expect(newPassword).toHaveAttribute('maxlength', '72');
  await newPassword.fill(resetPassword);
  await page.getByRole('button', { name: 'Show new password', exact: true }).click();
  await expect(newPassword).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Hide new password', exact: true }).click();
  await confirmPassword.fill('A different long password 2026!');
  await page.getByRole('button', { name: 'Set my new password' }).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('passwords don’t match');
  expect(confirmations).toEqual([]);
  await confirmPassword.fill(resetPassword);
  await pasteCode(code, '987-654');
  await page.getByRole('button', { name: 'Set my new password' }).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('incorrect, expired, or has been used');
  await expect(page.getByRole('button', { name: /^Resend in \d+s$/ })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Set my new password' })).toBeEnabled();
  await expectNoOverflow(page);
  await page.screenshot({ path: testInfo.outputPath('password-recovery-mobile.png'), fullPage: true });
  await pasteCode(code, '123 456');
  await page.getByRole('button', { name: 'Set my new password' }).click();

  await expect(page.getByText('Your password is updated.', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Username', { exact: true })).toHaveValue('recovered.usher');
  await expect(page.getByLabel('Password', { exact: true })).toBeFocused();
  await expect(page).toHaveURL(/\/login$/);
  expect(confirmations).toEqual([{ email: resetEmail, code: '987654', password: resetPassword }, { email: resetEmail, code: '123456', password: resetPassword }]);
  expect((await context.cookies()).some(cookie => cookie.name === 'wedding_session' && Boolean(cookie.value))).toBe(false);
});

test('an usher verifies an account email through the accessible mobile dialog', async ({ page }, testInfo) => {
  const newEmail = 'updated.usher@example.test';
  const requests: unknown[] = [];
  const confirmations: unknown[] = [];
  await login(page, 'usher');
  const accountResponse = await page.request.get('/api/auth/me');
  expect(accountResponse.status()).toBe(200);
  const account = (await accountResponse.json()).data as { id: string; email?: string; [key: string]: unknown };
  await page.route('**/api/auth/email-change/request', async route => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({ json: { data: { ...receipt, message: 'A verification code is on its way to your new email. Your current email will stay in place until you verify it.' } } });
  });
  await page.route('**/api/auth/email-change/confirm', async route => {
    confirmations.push(route.request().postDataJSON());
    await route.fulfill({ json: { data: { ...account, email: newEmail } } });
  });

  await page.getByRole('button', { name: 'Account email', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Account email', exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Your registered email', { exact: true })).toBeVisible();
  await expect(dialog.getByText(account.email || 'No recovery email added yet', { exact: true })).toBeVisible();
  await dialog.getByLabel('New email address', { exact: true }).fill(newEmail);
  await dialog.getByLabel('Current password', { exact: true }).fill(password);
  await dialog.getByRole('button', { name: 'Send verification code', exact: true }).click();
  await expect(dialog.getByLabel('Verification code', { exact: true })).toBeVisible();
  expect(requests).toEqual([{ email: newEmail, password }]);
  await expect(dialog.getByText(newEmail, { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: /^Resend code in \d+s$/ })).toBeDisabled();
  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoOverflow(page);
  expect((await dialog.boundingBox())!.width).toBeLessThanOrEqual(390);
  await page.screenshot({ path: testInfo.outputPath('account-email-mobile.png') });
  await pasteCode(dialog.getByLabel('Verification code', { exact: true }), '654 321');
  await expect(dialog.getByLabel('Verification code', { exact: true })).toHaveValue('654321');
  await dialog.getByRole('button', { name: 'Verify & update email', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Your account email has been updated.', { exact: true })).toBeVisible();
  expect(confirmations).toEqual([{ email: newEmail, code: '654321' }]);
  // The confirmation mock exercises the UI only; no server data or real email is changed.
  const unchanged = await page.request.get('/api/auth/me');
  expect((await unchanged.json()).data.email).toBe(account.email);
});

test('administrators can see optional recovery email fields in create and edit forms', async ({ page }) => {
  const mutations: string[] = [];
  page.on('request', request => {
    if (/\/api\/admin\/users(?:\/|$)/.test(request.url()) && ['POST', 'PATCH', 'DELETE'].includes(request.method())) mutations.push(request.url());
  });
  await login(page, 'admin');
  await page.goto('/admin/users');
  await expect(page.getByRole('heading', { name: 'Welcome team', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add team member', exact: true }).click();
  let dialog = page.getByRole('dialog', { name: 'Add to the welcome team', exact: true });
  const createEmail = dialog.getByLabel('Recovery email (optional)', { exact: true });
  await expect(createEmail).toBeVisible();
  await expect(createEmail).toHaveAttribute('type', 'email');
  await expect(createEmail).toHaveJSProperty('required', false);
  await createEmail.fill('optional@example.test');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: /^Edit / }).first().click();
  dialog = page.getByRole('dialog', { name: 'Edit team member', exact: true });
  const editEmail = dialog.getByLabel('Recovery email (optional)', { exact: true });
  await expect(editEmail).toBeVisible();
  await expect(editEmail).toHaveJSProperty('required', false);
  await expect(dialog.getByLabel('Reset password (optional)', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(mutations).toEqual([]);
});
