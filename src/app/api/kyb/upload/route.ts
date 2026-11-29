import { getUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { getCaseByOrg, addDocument } from "@/lib/kyb";
import { MAX_BYTES } from "@/lib/scan";
export const dynamic = "force-dynamic";

const back = (step: string, m: string) => new Response(null, { status: 303, headers: { location: `/dashboard/onboarding?step=${encodeURIComponent(step)}&m=${encodeURIComponent(m)}` } });
export async function POST(req: Request) {
  // Route handlers get no automatic CSRF origin check: enforce same-origin explicitly (cookie is also SameSite=Lax).
  const origin = req.headers.get("origin"), host = req.headers.get("host");
  if (!origin || !host || new URL(origin).host !== host) return new Response("Forbidden", { status: 403 });
  const u = await getUser();
  if (!u || u.kind !== "merchant" || !u.org_id || !can(u.role, "kyb:submit")) return new Response("Forbidden", { status: 403 });
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES + 64 * 1024) return back("0", "Fichier trop volumineux (5 Mo max)");
  let fd: FormData; try { fd = await req.formData(); } catch { return back("0", "Requête invalide"); }
  const step = String(fd.get("step") ?? "0").replace(/\D/g, "").slice(0, 2) || "0";
  const file = fd.get("file"), field = String(fd.get("field") ?? "");
  if (!(file instanceof File) || !field) return back(step, "Aucun fichier");
  const c = await getCaseByOrg(u.org_id); if (!c) return back(step, "Dossier introuvable");
  try {
    await addDocument(c, u, field, { name: file.name, data: Buffer.from(await file.arrayBuffer()) }, String(fd.get("expires_on") ?? "") || null);
    return back(step, "Document déposé");
  } catch (e) { return back(step, (e as Error).message); }
}
