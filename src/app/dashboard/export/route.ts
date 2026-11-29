import { q } from "@/lib/db";
import { getUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { audit } from "@/lib/audit";

const cell = (v: unknown) => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return `"${s.replaceAll('"', '""')}"`; }; // CSV-injection safe
// Tenant-scoped CSV of the caller's own payments (last 90 days, max 5000 rows).
export async function GET() {
  const u = await getUser();
  if (!u || u.kind !== "merchant" || !u.org_id || !can(u.role, "payments:read")) return new Response("Forbidden", { status: 403 });
  const rows = await q<Record<string, unknown>>("select id,created_at,status,currency,amount_minor,fee_minor,refunded_minor,description,customer_email from payments where org_id=$1 and created_at > now() - interval '90 days' order by created_at desc limit 5000", [u.org_id]);
  await audit({ actorId: u.id, role: u.role, action: "payments.export_csv", resource: "organization", resourceId: u.org_id, meta: { rows: rows.length } });
  const head = ["id", "created_at", "status", "currency", "amount_minor", "fee_minor", "refunded_minor", "description", "customer_email"];
  const body = [head.join(","), ...rows.map((r) => head.map((h) => cell(h === "created_at" ? new Date(r[h] as string).toISOString() : r[h])).join(","))].join("\n");
  return new Response(body, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="shyftpay-payments.csv"', "cache-control": "no-store" } });
}
