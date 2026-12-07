import { q } from "@/lib/db";
export const MAX_ORIGINS = 10;
const DEV_HOSTS = new Set(["localhost", "127.0.0.1"]);
/** Strict origin parser for the framing allowlist: https only (http only for localhost in development), no path/query/credentials, no wildcards, no IP literals. */
export function normalizeOrigin(raw: string, dev = process.env.NODE_ENV !== "production"): string {
  const v = String(raw ?? "").trim();
  if (!v || v.length > 200 || /[*\s]/.test(v)) throw new Error("Origine invalide : exemple https://boutique.example.dz (sans chemin, sans *)");
  let u: URL; try { u = new URL(v); } catch { throw new Error("Origine invalide : exemple https://boutique.example.dz"); }
  if (u.username || u.password || u.search || u.hash || u.pathname !== "/") throw new Error("Origine invalide : indiquez seulement le schéma, le domaine et le port");
  const local = DEV_HOSTS.has(u.hostname);
  if (u.protocol !== "https:" && !(dev && local && u.protocol === "http:")) throw new Error("Seul HTTPS est accepté pour une origine autorisée");
  if (!local && (!u.hostname.includes(".") || /^\d+(\.\d+){3}$/.test(u.hostname) || u.hostname.includes(":"))) throw new Error("Utilisez un nom de domaine complet (pas d’adresse IP)");
  return u.origin;
}
/** Shape check used wherever an origin is placed inside a CSP header (defence in depth: never trust DB content blindly). */
export const isSafeOrigin = (s: unknown): s is string => typeof s === "string" && /^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/i.test(s);
export async function listOrigins(orgId: string): Promise<string[]> { return (await q<{ o: string[] }>("select embed_origins o from organizations where id=$1", [orgId]))[0]?.o ?? []; }
export async function originsForPayment(paymentId: string): Promise<string[]> {
  const r = (await q<{ o: string[] }>("select g.embed_origins o from payments p join organizations g on g.id=p.org_id where p.id=$1", [paymentId]))[0];
  return (r?.o ?? []).filter(isSafeOrigin);
}
export async function addOrigin(orgId: string, raw: string): Promise<string> {
  const o = normalizeOrigin(raw);
  const cur = await listOrigins(orgId); if (cur.includes(o)) return o; if (cur.length >= MAX_ORIGINS) throw new Error(`Maximum ${MAX_ORIGINS} origines autorisées`);
  await q("update organizations set embed_origins = array_append(embed_origins, $2) where id=$1 and not ($2 = any(embed_origins))", [orgId, o]); return o;
}
export async function removeOrigin(orgId: string, origin: string) { await q("update organizations set embed_origins = array_remove(embed_origins, $2) where id=$1", [orgId, origin]); }
