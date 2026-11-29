import { q, pg } from "@/lib/db";
import { checkEnv } from "@/lib/env";
import { migrationStatus } from "@/lib/migrate";
export const dynamic = "force-dynamic";
/** Readiness: database reachable, schema current, configuration valid. Returns check names only (never values or error details). */
export async function GET() {
  const checks: Record<string, "ok" | "fail"> = {};
  try { await q("select 1"); checks.database = "ok"; } catch { checks.database = "fail"; }
  try { checks.migrations = checks.database === "ok" && (await migrationStatus(await pg())) === "current" ? "ok" : "fail"; } catch { checks.migrations = "fail"; }
  checks.config = checkEnv().ok ? "ok" : "fail";
  const ready = Object.values(checks).every((v) => v === "ok");
  return Response.json({ status: ready ? "ready" : "not_ready", checks }, { status: ready ? 200 : 503, headers: { "cache-control": "no-store" } });
}
