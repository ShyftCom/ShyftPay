/** Background workers. All of them claim work with row leases / compare-and-set / unique keys, so running several replicas is safe. */
export async function startBackgroundJobs() {
  (await import("./webhooks")).startDispatcher(); (await import("./billing")).startBillingLoop(); (await import("./mail")).startMailLoop(); (await import("./transfers")).startBankingLoop(); (await import("./integrity")).startIntegrityLoop(); (await import("./workflow")).startWorkflowLoop();
  const t = setInterval(async () => { try { (await import("./ratelimit")).purgeRateLimits().catch(() => undefined); (await import("./webauthn")).purgeChallenges().catch(() => undefined); } catch { /* next */ } }, 3_600_000); t.unref?.(); (globalThis as unknown as { __rlTimer?: NodeJS.Timeout }).__rlTimer = t;
}
export function stopBackgroundJobs() {
  const g = globalThis as unknown as Record<string, NodeJS.Timeout | undefined>;
  for (const k of ["__whTimer", "__billTimer", "__mailTimer", "__bankTimer", "__rlTimer", "__intTimer", "__wfTimer"]) { if (g[k]) clearInterval(g[k]); g[k] = undefined; }
}
