import { getUser } from "@/lib/auth";
import { createTicket, MAX_FILES } from "@/lib/support";
import { MAX_BYTES } from "@/lib/scan";
export const dynamic = "force-dynamic";
const go = (to: string, m?: string) => new Response(null, { status: 303, headers: { location: m ? `${to}${to.includes("?") ? "&" : "?"}m=${encodeURIComponent(m)}` : to } });
export async function POST(req: Request) {
  const origin = req.headers.get("origin"), host = req.headers.get("host"); if (!origin || !host || new URL(origin).host !== host) return new Response("Forbidden", { status: 403 }); // same-origin only (no automatic CSRF check in route handlers)
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES * (MAX_FILES + 1)) return go("/support", "Fichiers trop volumineux");
  let fd: FormData; try { fd = await req.formData(); } catch { return go("/support", "Requête invalide"); }
  const g = (k: string) => String(fd.get(k) ?? ""); const u = await getUser();
  const files = await Promise.all(fd.getAll("files").filter((f): f is File => f instanceof File && f.size > 0).map(async (f) => ({ name: f.name, data: Buffer.from(await f.arrayBuffer()) })));
  const rs = g("resource").split(":"); const resource = rs.length === 2 && rs[0] ? { type: rs[0], id: rs[1] } : null; const input = { subject: g("subject"), body: g("body"), category: g("category"), resource, files, sensitiveFiles: g("sensitive") === "on" };
  try {
    if (u && u.kind === "merchant" && u.org_id) { const r = await createTicket({ kind: "merchant_user", userId: u.id, orgId: u.org_id, email: u.email, name: u.name }, input); return go(`/dashboard/support/${r.id}`, r.rejected.length ? `Demande créée, mais ${r.rejected.length} fichier(s) refusé(s) par l’analyse de sécurité` : "Demande créée"); }
    if (u) return go("/support", "Utilisez l’espace support de votre compte");
    const r = await createTicket({ kind: "customer", email: g("email"), name: g("name"), orderToken: g("order") || undefined, honeypot: g("website") }, input);
    return go(`/support/t/${r.token}`, "Demande envoyée — un email de confirmation contient votre lien de suivi");
  } catch (e) { return go(u ? "/dashboard/support" : `/support${g("order") ? `?order=${encodeURIComponent(g("order"))}` : ""}`, (e as Error).message); }
}
