import { q } from "./db";

/**
 * Fixed-window rate limiter stored in the database, so limits hold across restarts and replicas (no Redis needed).
 * Returns true when the call is allowed, false when `max` has been exceeded in the current window.
 */
export async function hit(key: string, max: number, windowMs: number): Promise<boolean> {
  const secs = Math.max(1, Math.round(windowMs / 1000));
  const r = await q<{ n: number }>("insert into rate_limits(key,window_start) values($1, to_timestamp(floor(extract(epoch from now())/$2::int)*$2::int)) on conflict (key,window_start) do update set n=rate_limits.n+1 returning n", [key.slice(0, 200), secs]);
  return r[0].n <= max;
}
export async function resetLimit(key: string) { await q("delete from rate_limits where key=$1", [key.slice(0, 200)]); }
export async function purgeRateLimits() { return (await q("delete from rate_limits where window_start < now() - interval '2 days' returning key")).length; }
