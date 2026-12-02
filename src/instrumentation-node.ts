/** Node-runtime startup work (kept in its own module so the Edge bundle never sees pg/fs). */
export async function startNode() {
  const { assertEnv, checkEnv } = await import("./lib/env"); const { log } = await import("./lib/log");
  let env: ReturnType<typeof checkEnv>;
  try { env = process.env.NODE_ENV === "production" ? assertEnv() : checkEnv(); }
  catch (e) { log("error", (e as Error).message); console.error((e as Error).message); process.exit(1); } // Next.js swallows errors thrown from register(): exit explicitly so a misconfigured production pod never serves traffic
  for (const w of env.warnings) log("warn", `config: ${w}`);
  try { const { initTelemetry } = await import("./lib/otel-init"); if (await initTelemetry()) log("info", "tracing enabled (OTLP)"); } catch (e) { log("warn", `tracing disabled: ${(e as Error).message}`); }
  const { pg, closeDb } = await import("./lib/db");
  try { await pg(); } catch (e) { log("error", `database not ready at startup, will retry on first request: ${(e as Error).message}`); } // connect, migrate (dev) and start workers now instead of on the first request; a slow-waking managed database must not kill the instance
  let stopping = false;
  const shutdown = async (sig: string) => {
    if (stopping) return; stopping = true; log("info", `received ${sig}, draining`);
    const { stopBackgroundJobs } = await import("./lib/jobs"); stopBackgroundJobs();
    setTimeout(async () => { try { (await import("./lib/otel-init")).shutdownTelemetry(); } catch { /* ignore */ } await closeDb().catch(() => undefined); process.exit(0); }, Number(process.env.SHUTDOWN_GRACE_MS ?? 5000)).unref();
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM")); process.on("SIGINT", () => void shutdown("SIGINT"));
}
