import { z } from "zod";
import { q } from "./db";
import { authenticateKey, type ApiKey } from "./apikeys";

export class ApiError extends Error { constructor(public status: number, public type: string, message: string) { super(message); } }
type Ctx = { key: ApiKey; req: Request; params: Record<string, string>; body: unknown; origin: string };
const hits = new Map<string, { n: number; t: number }>();
const LIMIT = 120; // requests / minute / key (in-memory; Redis in production)
const json = (status: number, data: unknown, rid: string, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "x-request-id": rid, "cache-control": "no-store", ...extra } });

export function withApi(scope: string | null, fn: (c: Ctx) => Promise<{ status?: number; data: unknown }>) {
  return async (req: Request, ctx: { params: Promise<Record<string, string>> }) => {
    const rid = `req_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const path = new URL(req.url).pathname; let key: ApiKey | null = null; let status = 500;
    try {
      key = await authenticateKey(req.headers.get("authorization"));
      if (!key) { status = 401; return json(401, { error: { type: "authentication_error", message: "Clé API invalide, expirée ou révoquée" } }, rid, { "www-authenticate": "Bearer" }); }
      if (scope && !key.scopes.includes(scope)) { status = 403; return json(403, { error: { type: "permission_error", message: `Scope requis : ${scope}` } }, rid); }
      const now = Date.now(), h = hits.get(key.id);
      if (!h || now - h.t > 60_000) hits.set(key.id, { n: 1, t: now }); else if (++h.n > LIMIT) { status = 429; return json(429, { error: { type: "rate_limit_error", message: "Trop de requêtes" } }, rid, { "retry-after": "60" }); }
      let body: unknown = undefined;
      if (req.method === "POST") {
        const text = await req.text();
        if (text.length > 16_384) throw new ApiError(413, "invalid_request_error", "Corps trop volumineux");
        if (text) { try { body = JSON.parse(text); } catch { throw new ApiError(400, "invalid_request_error", "JSON invalide"); } }
      }
      const out = await fn({ key, req, params: ctx ? await ctx.params : {}, body, origin: new URL(req.url).origin });
      status = out.status ?? 200; return json(status, out.data, rid);
    } catch (e) {
      if (e instanceof ApiError) { status = e.status; return json(e.status, { error: { type: e.type, message: e.message } }, rid); }
      if (e instanceof z.ZodError) { status = 400; return json(400, { error: { type: "invalid_request_error", message: e.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") } }, rid); }
      console.error("[api]", rid, (e as Error).message); status = 500; return json(500, { error: { type: "api_error", message: "Erreur interne" } }, rid);
    } finally {
      q("insert into api_requests(org_id,key_id,method,path,status,ip) values($1,$2,$3,$4,$5,$6)", [key?.org_id ?? null, key?.id ?? null, req.method, path.slice(0, 200), status, (req.headers.get("x-forwarded-for") ?? "").split(",")[0].slice(0, 45) || null]).catch(() => undefined);
    }
  };
}
export const idemHeader = (req: Request) => { const v = req.headers.get("idempotency-key"); if (v && !/^[\w\-:.]{1,64}$/.test(v)) throw new ApiError(400, "invalid_request_error", "Idempotency-Key invalide (1-64 caractères)"); return v; };
