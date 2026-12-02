/** Background work. Recurring jobs are durable workflow singletons (see src/lib/recurring.ts); this only seeds them and starts the worker loop, which is safe on every replica. */
export async function startBackgroundJobs() {
  const { ensureRecurringJobs } = await import("./recurring"); const { startWorkflowLoop } = await import("./workflow");
  await ensureRecurringJobs().catch(() => undefined); startWorkflowLoop();
}
export function stopBackgroundJobs() {
  const g = globalThis as unknown as { __wfTimer?: NodeJS.Timeout };
  if (g.__wfTimer) clearInterval(g.__wfTimer); g.__wfTimer = undefined;
}
