import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { hash } from "bcryptjs";
import { JsonStore } from "../src/lib/data/store";
import { buildDemoDatabase } from "../src/lib/data/example";

let child: ChildProcess | undefined;
let shuttingDown = false;

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  child?.kill("SIGTERM");
  const deadline = setTimeout(() => {
    child?.kill("SIGKILL");
    process.exit(0);
  }, 4_000);
  deadline.unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
process.on("exit", () => child?.kill("SIGTERM"));

async function main() {
  await access(path.join(process.cwd(), ".next", "BUILD_ID")).catch(() => {
    throw new Error(
      "Build the production app with npm run build before running npm run test:e2e.",
    );
  });
  const directory = await mkdtemp(path.join(tmpdir(), "ever-after-e2e-"));
  const dataDir = path.join(directory, "data");
  const backupDir = path.join(directory, "backups");
  const timestamp = new Date().toISOString();
  const passwordHash = await hash(
    process.env.E2E_PASSWORD || "E2E-wedding-guest-2026!",
    12,
  );
  const database = buildDemoDatabase([
    {
      id: "USR-E2E-ADMIN",
      username: "admin",
      name: "Test event administrator",
      role: "admin",
      entrance: "Main entrance",
      active: true,
      createdAt: timestamp,
      sessionVersion: 0,
      passwordHash,
    },
    {
      id: "USR-E2E-USHER",
      username: "usher",
      name: "Test welcome usher",
      role: "usher",
      entrance: "Garden entrance",
      active: true,
      createdAt: timestamp,
      sessionVersion: 0,
      passwordHash,
    },
  ]);
  database.settings.backupIntervalMinutes = 1440;
  const store = new JsonStore({ dataDir, backupDir });
  try {
    await store.initialize();
    await store.transact(
      { id: "SYSTEM" },
      "E2E_INITIALIZED",
      "system",
      "test",
      (current) => Object.assign(current, database),
      { allowSystem: true },
    );
  } finally {
    await store.close();
  }
  const port = process.env.E2E_PORT || "3100";
  console.log(`Isolated end-to-end datastore: ${directory}`);
  // Explicit environment values take precedence over Next's .env/.env.local.
  // Each launch has new credentials/session signing material and its own files.
  child = spawn(
    process.execPath,
    [
      path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next"),
      "start",
      "--hostname",
      "127.0.0.1",
      "--port",
      port,
    ],
    {
      cwd: process.cwd(),
      windowsHide: true,
      stdio: "inherit",
      env: {
        ...process.env,
        NODE_ENV: "production",
        NEXT_TELEMETRY_DISABLED: "1",
        PORT: port,
        APP_ORIGIN: `http://localhost:${port}`,
        SESSION_SECRET: randomBytes(48).toString("hex"),
        DATA_DIR: dataDir,
        BACKUP_DIR: backupDir,
        TRUST_PROXY: "false",
      },
    },
  );
  child.on("error", (error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
  child.on("exit", (code) => process.exit(shuttingDown ? 0 : (code ?? 1)));
}

void main().catch((error: unknown) => {
  console.error(
    error instanceof Error
      ? error.message
      : "Unable to start the isolated test server.",
  );
  process.exitCode = 1;
});
