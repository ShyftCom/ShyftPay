import { getUser } from "@/lib/auth";
import { addMessage, loadByToken, loadTicket, MAX_FILES, type Viewer, type Status } from "@/lib/support";
import { MAX_BYTES } from "@/lib/scan";
import { can } from "@/lib/rbac";
export const dynamic = "force-dynamic";
const go = (to: string, m: string) => new Response(null, { status: 303, headers: { location: `${to}${to.includes("?") ? "&" : "?"}m=${encodeURIComponent(m)}` } });
export async function POST(req: Request) {
  const origin = req.headers.get("origin"), host = req.headers.get("host"); if (!origin || !host || new URL(origin).host !== host) return new Response("Forbidden", { status: 403 });
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES * (MAX_FILES + 1)) return go("/support", "Fichiers trop volumineux");
  let fd: FormData; try { fd = await req.formData(); } catch { return go("/support", "Requête invalide"); }
  const g = (k: string) => String(fd.get(k) ?? ""); const u = await getUser(); const token = g("token"); let v: Viewer | null = null; let back = "/support"; let id = g("ticket");
  if (token) { const t = await loadByToken(token); if (t) { v = { kind: "token", token }; id = t.id; back = `/support/t/${token}`; } }
  else if (u && u.kind === "staff" && can(u.role, "support:handle")) { v = { kind: "staff", id: u.id, role: u.role }; back = `/admin/support/${id}`; }
  else if (u && u.kind === "merchant" && u.org_id) { v = { kind: "merchant", id: u.id, role: u.role, orgId: u.org_id }; back = `/dashboard/support/${id}`; }
  if (!v || !/^[0-9a-f-]{36}$/.test(id)) return new Response("Forbidden", { status: 403 });
  const files = await Promise.all(fd.getAll("files").filter((f): f is File => f instanceof File && f.size > 0).map(async (f) => ({ name: f.name, data: Buffer.from(await f.arrayBuffer()) })));
  try { const r = await addMessage(v, id, { body: g("body"), internal: g("internal") === "on", files, sensitiveFiles: g("sensitive") === "on", status: (g("status") || undefined) as Status | undefined }); void loadTicket; return go(back, r.rejected.length ? `Message envoyé, mais ${r.rejected.length} fichier(s) refusé(s)` : "Message envoyé"); }
  catch (e) { return go(back, (e as Error).message); }
}
