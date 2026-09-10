# Ever After · wedding reception

A private, mobile-first guest directory and arrival desk for one wedding. Ushers search locally, see the assigned table immediately, check in whole or partial parties, and keep working through temporary connectivity loss. Administrators manage invitations, tables, accounts, imports, attendance, audit history and verified backups.

The persistent datastore is **six separate JSON files on local disk**. Run **one application process** on one Ubuntu VPS. No hosted database or external authentication service is required.

## Requirements

- Node.js **24 LTS** and a recent pnpm. Node 24 is the active LTS line at the time of implementation; use a supported LTS release from the [official release schedule](https://github.com/nodejs/Release).
- Persistent local disk with room for the live data, transaction journal and retained snapshots.
- For production: Ubuntu, Nginx, PM2, a domain and HTTPS. The chosen application port must remain private.
- For end-to-end tests: Playwright Chromium (`pnpm exec playwright install chromium`).

## Local setup

```bash
pnpm install --frozen-lockfile
cp .env.example .env.local
```

Set `SESSION_SECRET` in `.env.local` to a random value of at least 32 characters. Generate a value with:

```bash
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Choose any free port from 1 to 65535 with `PORT` in `.env.local`; 3000 is only the example default. For local development, keep `APP_ORIGIN` on the same port, such as `PORT=4200` with `APP_ORIGIN=http://localhost:4200`. The exact origin includes the protocol and port and has no trailing slash.

For an empty real installation:

```bash
npm run data:init
npm run create-admin
npm run dev
```

`create-admin` asks for a username and hidden password. Passwords must have at least 12 characters and at most 72 UTF-8 bytes. It writes only a bcrypt hash. For unattended provisioning, provide `ADMIN_USERNAME`, `ADMIN_NAME`, optional `ADMIN_EMAIL` and `ADMIN_PASSWORD` through a protected environment and remove the provisioning password afterwards. A registered email enables account recovery once SMTP is configured.

For a fictional development demonstration, use an empty datastore instead:

```bash
npm run demo
npm run dev
```

The demo creates 60 fictional invitations, 12 tables, family aliases, VIPs and example arrivals. It generates random `admin` and `usher` passwords and prints them once in your terminal. Optional `DEMO_ADMIN_PASSWORD` and `DEMO_USHER_PASSWORD` environment variables let you choose your own passwords. Demo initialization refuses to replace an existing installation. The `data.example/` directory contains fictional data without usable login credentials; generate demo accounts through the CLI.

Open `http://localhost:<PORT>` using the value you configured. Admins open the reception dashboard; ushers open guest search. Administrators can also switch to the usher view.

## Environment

| Variable | Purpose |
| --- | --- |
| `SESSION_SECRET` | Random HMAC signing secret, 32 characters minimum. Production startup fails without it. Rotating it signs everybody out. |
| `APP_ORIGIN` | Exact public HTTPS origin in production, for example `https://reception.example.com`. Used to validate every state-changing request. |
| `TRUST_PROXY` | Set `true` only behind the supplied Nginx proxy with the Node port private. Otherwise forwarded IP headers are ignored. |
| `DATA_DIR` | Absolute persistent data directory; defaults to `./data`. |
| `BACKUP_DIR` | Absolute snapshot directory; defaults to `./backups`. Keep it outside `DATA_DIR`. |
| `PORT` | Private application listener port, from 1 to 65535. Defaults to 3000 when omitted. Choose any free port and use the same value in Nginx. Shell values override `.env.local` and `.env`. |
| `NODE_ENV` | `production` on the VPS; set by PM2. |
| `NEXT_MANUAL_SIG_HANDLE` | PM2 sets this to `true` so shutdown waits for the datastore queue to finish. |
| `SMTP_HOST`, `SMTP_PORT` | Your delivery provider's SMTP hostname and port. Email verification requires all six SMTP settings. |
| `SMTP_SECURE` | Exactly `false` for required STARTTLS, usually port 587; `true` for immediate TLS, usually port 465. |
| `SMTP_USER`, `SMTP_PASS` | SMTP authentication credentials, kept only in protected environment configuration. |
| `SMTP_FROM` | One plain, provider-approved sender email address, such as `reception@example.com`. |
| `ADMIN_EMAIL` | Optional initial administrator recovery email, consumed by `create-admin`. |

The app commands, PM2 configuration and CLI read `.env.local` and `.env`, with the shell and then `.env.local` taking precedence. This project loads those files before starting Next.js so `PORT` can control the HTTP listener. Never commit environment files. Development can use an ephemeral signing secret if none is configured, which means restarting the server expires its sessions. Configure a persistent secret for dependable testing.

Production startup requires an explicit `APP_ORIGIN`. HTTPS is required except for `localhost`, `127.0.0.1` and IPv6 loopback, which allow local testing of the production build over HTTP. This exception does not permit an HTTP public hostname or LAN IP.

## Account recovery and email changes

Register each team member's unique recovery email in **Team**. Existing accounts without an email continue to work; an administrator can add their address or reset their password. Clearing the email in Team disables recovery for that account. The initial administrator can receive an address through `ADMIN_EMAIL` during provisioning.

To enable email codes, fill all six SMTP settings in `.env` or `.env.local`, using credentials and an approved sender from your mail provider. For example:

```env
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-provider-username
SMTP_PASS=your-provider-password
SMTP_FROM=reception@example.com
```

Port 587 uses mandatory STARTTLS; sending fails if the encrypted upgrade is unavailable. For implicit TLS use port 465 with `SMTP_SECURE=true`. Certificate verification is always enabled, and provider connections have short timeouts with a 20-second overall delivery deadline. The implementation uses Nodemailer's documented [SMTP TLS and timeout controls](https://nodemailer.com/smtp). Plaintext SMTP fallback, disabled certificate checks and message-content logging are not enabled.

Restart the app after changing environment settings. Before the event, test recovery with an account and mailbox you control and confirm delivery, including the spam folder. Follow your provider's sender/domain verification instructions. The test suite mocks the SMTP transport and sends no real messages; configuring SMTP alone also sends nothing.

On the sign-in page, choose **Forgot password**, enter the registered email, and enter the six-digit code together with a new password. The response deliberately does not reveal whether an address belongs to an active account. Codes expire after 10 minutes, allow at most five verification attempts, and can be used once. Wait at least 60 seconds before requesting another code; additional request and verification rate limits prevent abuse. A replacement code invalidates the previous one. Successful password recovery revokes existing sessions, so sign in again with the new password.

To change your registered email while signed in, select **Account email** beneath your profile in the sidebar, supply your current password and the new address, then enter the code sent to that new mailbox. The current address stays in place until verification succeeds. The new address must not belong to another account. Successful verification revokes older sessions and refreshes the current browser's session.

Only a keyed code hash, expiry, attempt count and challenge metadata are stored. Raw codes are never written to the datastore or logs. Password changes, administrative account changes and backup restores invalidate outstanding challenges. SMTP delivery runs after the generic request response; a provider failure clears that particular pending challenge and records a sanitized failure event. If mail does not arrive, check the address, wait for the resend timer and ask an administrator to inspect the `account_email_delivery_failed` event and provider configuration. SMTP errors returned to the app contain no credentials, recipient details or provider transcript.

## Application and API

Usher pages: `/usher/search`, `/usher/guest/[id]`, `/usher/recent`.

Admin pages: `/admin`, `/admin/guests`, `/admin/guests/[id]`, `/admin/tables`, `/admin/users`, `/admin/checkins`, `/admin/import`, `/admin/export`, `/admin/backups`, `/admin/audit`, `/admin/settings`, `/admin/system`.

Route handlers share centralized authentication, authorization, input validation and error handling in `src/lib/server/api.ts`. JSON responses use `{ "data": ... }` on success and `{ "error": "...", "code": "...", "details": ... }` on failure. Every write requires a matching `Origin` header. Protected account and reception actions also require a valid HttpOnly session cookie; login and password recovery are available before signing in. Normal browser requests provide the required headers automatically.

| Endpoint | Purpose |
| --- | --- |
| `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` | Authentication |
| `POST /api/auth/password-reset/request`, `/confirm` | Request an email code and reset a forgotten password |
| `POST /api/auth/email-change/request`, `/confirm` | Verify and change the signed-in account's email |
| `GET /api/sync/bootstrap` | Sanitized directory, current user, guest arrival states and session expiry |
| `GET /api/sync/changes?version=...` | Directory refresh, or an unchanged response |
| `POST /api/checkins`, `POST /api/sync/checkins` | Idempotent arrival; guest ID, count and unique client operation ID are required |
| `POST /api/checkins/[eventId]/reverse` | Audited reversal with a reason |
| `GET /api/admin/overview` | Dashboard snapshot and attendance aggregates |
| `GET/POST /api/admin/guests`, `/tables`, `/users` | List or create records |
| `GET/PATCH /api/admin/guests/[id]`, `/tables/[id]`, `/users/[id]` | View or update records |
| `GET/PATCH /api/admin/settings` | Event branding and operational settings |
| `POST /api/admin/import/preview`, `/apply` | Map, validate and import spreadsheet rows |
| `GET /api/admin/export/guests`, `/checkins`, `/audit` | CSV or Excel download using `?format=csv` or `?format=xlsx` |
| `GET/POST /api/admin/backups` | List or create snapshots |
| `GET /api/admin/backups/[id]/download` | Download an admin-only JSON snapshot |
| `POST /api/admin/backups/[id]/restore` | Restore a verified server snapshot |
| `GET /api/admin/audit` | Filter by `actor`, `action`, `guest`, `from`, `to`; the same filters work for audit exports |
| `GET /api/admin/system` | Validation, account counts, capacity and actual datastore write test |

Check-in requests may include `expectedArrived` to detect changes since a device last synchronized. A retried operation ID returns its original event. Reusing an ID for a different guest, actor or count is rejected. A second arrival for a full party conflicts. Partial arrivals require the current expected count, and total arrivals cannot exceed the invitation unless a configured administrator override is explicitly requested. Reversals append events instead of removing history.

## Persistence and recovery design

`src/lib/data/store.ts` is the only persistent data gateway. Each operation joins an in-process queue, takes a `proper-lockfile` exclusive directory lock, reads and validates the latest data, applies its mutation and validates the result. The directory lock has a heartbeat, a 30-second stale threshold and bounded retries. All processes, including maintenance CLIs, share this lock.

Atomic writes create a temporary file alongside the destination, write and flush the complete JSON, rename it, and flush the parent directory on supported systems. File permissions default to `0600`, directories to `0700`. Multiple JSON renames alone are not a multi-file transaction, so each mutation first writes a validated write-ahead journal at `data/journal/pending.json`. The journal contains the complete resulting snapshot, including the audit entry. Before further reads or writes, an unfinished journal is replayed idempotently. This prevents check-in history and audit history from disagreeing after a process interruption. A disk failure can still require recovery from an independent backup.

Startup validates all files and references. Missing files in a partial installation, malformed JSON, duplicate IDs/usernames and broken references fail safely. A completely empty installation can initialize; a damaged installation is never silently emptied. Preserve invalid files and inspect the validation error before recovery.

```text
data/
  guests.json
  tables.json
  users.json
  checkins.json
  audit-log.json
  settings.json
  journal/             temporary recovery journal
backups/
  <timestamp-id>/       complete verified snapshot plus manifest.json
```

Guests are deactivated instead of deleted. Table deactivation is blocked while active invitations still reference it. The last active administrator cannot be removed or demoted. Password reset, account deactivation, role changes, logout and restore invalidate affected sessions. All private responses use `Cache-Control: private, no-store`; password hashes and audit logs never enter an usher bootstrap.

## Importing guests

1. Create your tables in **Tables**, with labels such as `7`, `VIP-1` or `Head Table`.
2. Prepare one `.xlsx` worksheet or UTF-8 `.csv` file with a header row.
3. In **Import**, upload the file and map headers to Name, Table, Party size, Aliases, Phone, Category, VIP and Notes. Optional ID values must be unique.
4. Review the preview, row-numbered errors and possible duplicate-name/phone warnings. Fix unknown or inactive tables before continuing.
5. Apply the import. The server revalidates every row against the latest datastore inside the lock and creates a mandatory verified backup. It applies all rows or none.

Imports **add invitations**. They do not replace the existing guest list or overwrite matching IDs. Edit an existing invitation in Guests. Separate aliases with semicolons or pipes. Acceptable VIP values include `Yes/No`, `True/False` and `1/0`. Keep phone columns as text in Excel to preserve leading zeroes. Table values can match either the table's internal ID or its visible label. Import limits are 8 MB, 10,000 guest rows and 100 columns. The multipart body is bounded while streaming, including requests without Content-Length. Before parsing Excel, ZIP entries are checked and inflated with strict limits: 1,000 archive entries, 16 MB per entry, 32 MB in total and 10,001 worksheet rows including headers. Abnormal compression, overlapping archive entries, XML entity declarations and forged sizes are rejected. Copy the guest worksheet into a clean workbook if an unrelated large sheet exceeds these limits. Formulas are rejected; paste their values first.

CSV and Excel exports guard against spreadsheet formula injection. Check-in reports include the current allocation and the table recorded at the last event so a later seating correction does not rewrite history.

## Backups and restore

The application scheduler creates a snapshot every 15 minutes by default. Admin settings control the interval and retained snapshot count (default 96). Snapshots are validated before they become available and the oldest verified snapshots are pruned to the configured retention count. Mandatory backup failure aborts an import, restore or configured destructive operation.

```bash
npm run validate-data
npm run backup
npm run restore -- BACKUP_ID
```

Running `npm run restore` without an ID lists available snapshots. Normal restore validates the selected snapshot and creates a pre-restore snapshot before committing. All users must sign in and refresh their guest directory afterwards. The same workflow is available in the admin Backups page.

If live data is corrupt and normal authenticated access cannot start:

```bash
pm2 stop wedding-reception
npm run restore -- BACKUP_ID --recover-corrupt
npm run validate-data
pm2 start wedding-reception
```

The explicit recovery command preserves every damaged source file in a `RECOVERY-...` directory before restoring a verified snapshot. Recovery directories are retained outside normal pruning. Inspect them before eventual manual disposal. Restore only backups from this application's trusted storage. Downloaded snapshots include password hashes and guest information; protect them like the live data.

Local snapshots protect against operator errors and interrupted writes, not loss of the VPS disk. Arrange an encrypted off-server copy of verified snapshot directories, with access and retention appropriate to private guest information. Copy a completed timestamp directory after it appears in the backup list; never copy an in-progress `.tmp` directory. To recover onto a new VPS, place trusted snapshot directories (including each manifest) in `BACKUP_DIR`, initialize an empty datastore, then run the restore CLI.

## Ubuntu production deployment

Install Node 24 LTS using your preferred supported installation method. Install pnpm and PM2, then create a dedicated application user. The example layout is:

```text
/srv/wedding-guest-system/
  app/       application checkout and build
  data/      persistent private files
  backups/   persistent snapshots
  logs/      PM2 logs
```

As a sudo-capable operator:

```bash
sudo adduser --disabled-password --gecos "" wedding
sudo install -d -o wedding -g wedding -m 750 /srv/wedding-guest-system
sudo install -d -o wedding -g wedding -m 700 /srv/wedding-guest-system/data /srv/wedding-guest-system/backups /srv/wedding-guest-system/logs
sudo apt update
sudo apt install nginx certbot
sudo npm install --global pnpm pm2
```

Clone or copy this project to `/srv/wedding-guest-system/app`, owned by `wedding`. The Nginx user needs no access to the private datastore. As the `wedding` user, from `app/`:

```bash
pnpm install --frozen-lockfile
cp .env.example .env.local
chmod 600 .env.local
```

Edit `.env.local` with a unique production secret, your exact HTTPS `APP_ORIGIN`, a free private `PORT`, `TRUST_PROXY=true` and the absolute `DATA_DIR` and `BACKUP_DIR` shown above. `TRUST_PROXY=true` is appropriate only because the supplied Nginx configuration overwrites the IP header and Node listens on loopback. Do not use demo data for the wedding.

```bash
npm run data:init
npm run create-admin
npm run validate-data
npm run lint
npm run typecheck
npm test
npm run build
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup
```

Run the startup command PM2 prints with the requested privileges so the service returns after a VPS reboot. The supplied ecosystem uses `instances: 1` and `exec_mode: 'fork'`, a 30-second shutdown timeout, automatic restart and protected log paths. Do not scale it, use cluster mode, or use zero-downtime overlapping process reloads. Use `pm2 restart wedding-reception` when upgrading.

To change the listener after the first deployment, edit `PORT` in `.env.local`, update the Nginx `proxy_pass` port to match, and run `pm2 restart ecosystem.config.cjs --update-env`. Validate with `pm2 logs wedding-reception`, `sudo nginx -t`, and a request to the public HTTPS address. Keep the selected port bound to loopback and closed in the public firewall.

Set up DNS before obtaining a certificate. First copy `deploy/nginx-bootstrap.conf` to `/etc/nginx/sites-available/wedding-reception`, replacing `reception.example.com` with the real hostname. Enable that temporary HTTP site and issue a webroot certificate:

```bash
sudo install -d -m 755 /var/www/html/.well-known/acme-challenge
sudo ln -s /etc/nginx/sites-available/wedding-reception /etc/nginx/sites-enabled/wedding-reception
sudo nginx -t
sudo systemctl reload nginx
sudo certbot certonly --webroot -w /var/www/html -d reception.example.com
```

Replace the temporary site with `deploy/nginx.conf`, replacing every `reception.example.com` with your hostname and `__APP_PORT__` with the same numeric `PORT` from `.env.local`. Disable the default site if it conflicts. Certificate paths must match the issued certificate. For example, if `PORT=4200`, the upstream line becomes `proxy_pass http://127.0.0.1:4200;`.

```bash
sudo nginx -t
sudo systemctl reload nginx
sudo certbot renew --dry-run
```

The permanent configuration preserves the webroot challenge path for automatic renewal. Configure a Certbot deployment hook to reload Nginx after a successful renewal so it loads the new certificate. Verify renewal with a dry run before the event. Enable only SSH, HTTP and HTTPS in the VPS firewall. Next.js listens on `127.0.0.1:<PORT>`; the public must not reach that port directly. Nginx overwrites client IP forwarding headers used by login rate limits, compresses directory responses and explicitly blocks `/data`, `/backups` and dot files.

Verify the HTTPS login page, secure cookie and blocked paths:

```bash
curl -I https://reception.example.com/login
curl -I https://reception.example.com/data/guests.json
curl -I https://reception.example.com/backups/
pm2 status
```

Both private paths must return 404. In Admin → System, validate data and the write test; then create and download a manual backup. Test from at least one actual usher phone on the venue's network.

## Usher onboarding and offline operation

Give each usher a personal account and entrance assignment. On their phone, sign in over HTTPS, open guest search and tap **Refresh guest list**. Confirm the directory is cached and ready for offline search. Where the browser supports it, install using its Add to Home Screen or Install action. iOS requires Safari's Share → Add to Home Screen.

Guest lookup uses Fuse.js over an IndexedDB directory with normalized names, aliases, groups and permitted phone data. Keystrokes do not call the server. Phones are not displayed unnecessarily. IndexedDB stores no passwords, password hashes or admin snapshots. The directory is bound to the signed-in account and session expiration; sign out clears local private data. Treat each usher's phone as a device holding private guest information and sign it out after the event.

When offline, an arrival gets a random operation UUID and device UUID, is stored locally, and appears as pending. Reconnection retries safely. If another usher already checked the party in or changed its arrival count, the server returns a conflict; the app keeps that conflict visible for review. A pending action is not a confirmed server arrival. Do not erase browser storage, uninstall the app or leave pending arrivals behind when changing devices. Reauthenticate if the session expires, then synchronize.

New application code does not remain cached indefinitely: the service-worker update flow refreshes the app shell while preserving the private directory and queue in IndexedDB. API responses are not service-worker cached. Refresh the guest list after an administrator changes table allocations.

## Event-day checklist

1. Confirm the final spreadsheet and create a manual backup.
2. Import and validate every invitation. Resolve unknown assignments and over-capacity tables.
3. Confirm at least two active administrators and the usher accounts/entrances.
4. Check Admin → System: data valid, accounts active, no unassigned invitations, write test passes, recent backup available.
5. Ask every usher to sign in, refresh the directory and verify offline readiness.
6. On a designated fictional test invitation, test search, partial arrival if used, confirmation and reversal. Never use a real guest to perform a test arrival.
7. Test one phone briefly in airplane mode: lookup, pending arrival and successful synchronization after reconnection.
8. Create the final pre-event backup, charge phones and identify the help desk.
9. Begin admissions. Keep an administrator available for guest and table corrections.

| Situation | Action |
| --- | --- |
| Internet drops | Keep searching the cached directory; arrivals show pending. Reconnect and review synchronization conflicts. |
| Guest cannot be found | Try aliases/another spelling or permitted phone digits; direct them to the help desk for an admin lookup or invitation correction. |
| Phone dies | Use a different device/account with a refreshed directory. Recover the original phone's pending queue before erasing or reassigning it. |
| Wrong guest checked in | Open the recent arrival, reverse with a reason if permitted, or ask an administrator. Original history remains. |
| Table changes | Administrator updates the invitation; ushers refresh the directory before directing the guest. |
| App restarts | The journal recovers committed work, then clients safely retry pending operations. Check the readiness screen. |
| Session expires | Sign in again online with the same account and synchronize the queue. |

## Verification

```bash
npm run lint
npm run typecheck
npm test
npm run build
pnpm exec playwright install chromium
npm run test:e2e
npm run validate-data
npm run backup
```

Unit and integration tests use temporary private datastores. They cover schemas and references, arrival derivation, concurrent arrivals, idempotency, partial parties, reversals, atomic writes, journal recovery, backup retention and restore, authentication and authorization, session invalidation, privacy, CSV/XLSX import and exports. Playwright covers the principal browser workflows; use the project's test configuration and fictional test fixtures. Never point tests or demos at the real wedding datastore.

The Playwright suite starts its own production server at `http://localhost:3100`, creates fresh fictional data in a temporary directory and overrides the data paths and signing secret. It does not use your local wedding data. It uses bundled Chromium by default. To use an installed Chrome instead, set `PLAYWRIGHT_CHANNEL=chrome` before running `npm run test:e2e`.

Local verification on 10 September 2026 passed lint, TypeScript checks, 85 unit/integration tests, the production build and all 13 Playwright tests. Browser checks include admin and usher login, guest creation, partial arrivals and reversal, imports/exports, offline reload and queued synchronization, duplicate retries, two-device conflicts, logout privacy, concurrency, and layouts at 320, 360, 390, 412, 768 and 1440 pixels. The three account UI checks cover mobile password recovery, verified email changes and optional Team email fields; these mock only the new recovery endpoints. Separate route integration tests exercise real OTP hashing, expiry, attempt limits, concurrent consumption, session revocation, uniqueness and restore invalidation, while SMTP tests mock the transport. No real emails were sent. The data validation, backup and isolated restore checks also passed. The supplied Nginx and PM2 configurations target Ubuntu; live VPS deployment and physical iOS/Android installation require verification on those environments.

## Troubleshooting and upgrades

- **Login loops or write rejected:** ensure HTTPS, the exact `APP_ORIGIN`, a stable signing secret and correct VPS clock. A production secure cookie will not work over plain HTTP.
- **Datastore invalid:** stop manual edits, run `validate-data`, preserve the reported file and use a verified restore. Never replace failed JSON with empty arrays.
- **Store busy:** retry after a moment. Inspect `pm2 logs wedding-reception`; verify that exactly one application process is running and that no maintenance CLI is stalled. Do not remove an active lock.
- **Backup failed:** check free disk space and ownership of data/backups; mandatory operations remain aborted until backups work.
- **Import error:** use the first worksheet, unique headers, plain values, existing active tables and semicolon-separated aliases. Save a CSV as UTF-8.
- **Offline directory unavailable:** each phone must finish an authenticated online refresh before it can work offline. Browser private mode or aggressive storage clearing may remove its cache.
- **Proxy upload rejected:** the application permits an 8 MB file; Nginx allows 9 MB including multipart overhead.

Before upgrading, create a verified backup and ensure ushers have synchronized. Stage the new checkout separately, install the locked dependencies, run lint/typecheck/tests and build, then briefly stop the PM2 process while switching the application release. Keep `DATA_DIR`, `BACKUP_DIR`, environment secrets and logs outside release directories. Start one process, validate data, inspect startup logs and test login/check-in/reversal. Ask ushers to accept the app update and refresh their directories. Roll back application code only when its data schemas remain compatible; otherwise use the pre-upgrade verified snapshot with an explicit restore.

The datastore validates at startup, logs failures without passwords or session tokens, and drains pending filesystem operations on PM2 shutdown. Keep log rotation and off-server backups configured for the event. After the wedding, export approved reports, sign out devices and apply your agreed retention/deletion policy to guest data and backups.
