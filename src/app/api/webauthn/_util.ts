import { getUser, throttle, type User } from "@/lib/auth";
import { relyingParty, PasskeyError } from "@/lib/webauthn";
export const json = (b: unknown, status = 200) => Response.json(b, { status, headers: { "cache-control": "no-store" } });
/** Same-origin only (CSRF) + per-IP throttle. Returns a Response to short-circuit, or the relying party. */
export async function gate(req: Request, bucket: string, max: number) {
  const origin = req.headers.get("origin"), host = req.headers.get("host");
  if (!origin || !host || new URL(origin).host !== host) return json({ error: "forbidden" }, 403);
  const ip = (req.headers.get("x-forwarded-for") ?? "local").split(",")[0].trim();
  if (!(await throttle(`wa:${bucket}:${ip}`, max, 10 * 60_000))) return json({ error: "rate_limited" }, 429);
  return relyingParty({ origin });
}
const STEP_UP_MS = 10 * 60_000;
export async function requireUserForPasskey(): Promise<User | Response> {
  const u = await getUser(); if (!u) return json({ error: "unauthenticated" }, 401);
  if (u.totp_enabled && !(u.mfa_at && Date.now() - new Date(u.mfa_at).getTime() < STEP_UP_MS)) return json({ error: "stepup" }, 403); // recent 2FA needed to add a login method
  return u;
}
export const fail = (e: unknown) => e instanceof PasskeyError ? json({ error: e.message }, 400) : json({ error: "server_error" }, 500);
