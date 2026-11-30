import { q } from "@/lib/db";
import { getUser } from "@/lib/auth";
import { can } from "@/lib/rbac";

/** Read-only summary for the Developers drawer. Org-scoped, same permission as the Developers page, never returns secrets or key hashes. */
export async function GET() {
  const u = await getUser();
  if (!u || u.kind !== "merchant" || !u.org_id || !can(u.role, "developers:manage")) return new Response("Forbidden", { status: 403, headers: { "cache-control": "no-store" } });
  const org = u.org_id;
  const [keys, endpoints, deliveries, requests] = await Promise.all([
    q<{ name: string; kind: string; prefix: string; last_used_at: string | null; expires_at: string | null; revoked_at: string | null }>("select name,kind,prefix,last_used_at,expires_at,revoked_at from api_keys where org_id=$1 order by created_at desc limit 10", [org]),
    q<{ url: string; enabled: boolean }>("select url,enabled from webhook_endpoints where org_id=$1 order by created_at desc limit 10", [org]),
    q<{ type: string; status: string; response_code: number | null; created_at: string }>("select e.type,d.status,d.response_code,d.created_at from webhook_deliveries d join webhook_events e on e.id=d.event_id where e.org_id=$1 order by d.created_at desc limit 10", [org]),
    q<{ method: string; path: string; status: number; created_at: string }>("select method,path,status,created_at from api_requests where org_id=$1 order by created_at desc limit 15", [org]),
  ]);
  return Response.json({ keys, endpoints, deliveries, requests }, { headers: { "cache-control": "no-store" } });
}
