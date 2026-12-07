import { createHash, timingSafeEqual } from "node:crypto";
import { ensureRecurringJobs } from "@/lib/recurring";
import { runDue } from "@/lib/workflow";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
/** Wakes the durable job queue on hosts where the in-process worker sleeps between requests (serverless). Safe to call often and concurrently: runs are claimed with leases.
 *  Auth: `Authorization: Bearer $CRON_SECRET` (Vercel Cron sends it automatically). Disabled when no secret of at least 16 characters is set. */
const sha = (s: string) => createHash("sha256").update(s).digest();
async function handle(req: Request) {
  const secret = process.env.CRON_SECRET ?? "";
  if (secret.length < 16 || !timingSafeEqual(sha(req.headers.get("authorization") ?? ""), sha(`Bearer ${secret}`))) return new Response("Not found", { status: 404 });
  await ensureRecurringJobs();
  const until = Date.now() + 30_000; let steps = 0;
  for (let round = 0; round < 3 && Date.now() < until; round++) { const n = await runDue(20); steps += n; if (!n) break; }
  return Response.json({ ok: true, steps }, { headers: { "cache-control": "no-store" } });
}
export const GET = handle;
export const POST = handle;
