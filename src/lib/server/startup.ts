import { store, logEvent } from "@/lib/data";
import { assertSessionConfiguration } from "./auth";

export async function startServer() {
  assertSessionConfiguration();
  await store.initialize();
  await store.startBackupScheduler();
  logEvent("info", "application_started", { mode: process.env.NODE_ENV });
  const globalState = globalThis as typeof globalThis & { weddingShutdownRegistered?: boolean };
  if (!globalState.weddingShutdownRegistered) {
    globalState.weddingShutdownRegistered = true;
    const shutdown = () => { void store.close().then(() => {
      logEvent("info", "datastore_shutdown_complete");
      if (process.env.NEXT_MANUAL_SIG_HANDLE === "true") process.exit(0);
    }).catch(() => { logEvent("error", "datastore_shutdown_failed"); if (process.env.NEXT_MANUAL_SIG_HANDLE === "true") process.exit(1); }); };
    process.once("SIGTERM", shutdown);
    process.once("SIGINT", shutdown);
  }
}
