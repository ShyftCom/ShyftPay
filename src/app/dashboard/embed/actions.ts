"use server";
import { redirect } from "next/navigation";
import { requireUser, requireStepUp } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { addOrigin, removeOrigin } from "@/lib/embed";
const back = (m: string) => redirect(`/dashboard/embed?m=${encodeURIComponent(m)}`);
/** Who may frame the card fields is a security control: developers only, recent MFA, audited. */
export async function addOriginAction(fd: FormData) {
  const u = await requireUser("merchant", "developers:manage"); await requireStepUp(u);
  let msg = "Domaine ajouté";
  try { const o = await addOrigin(u.org_id!, String(fd.get("origin") ?? "")); await audit({ actorId: u.id, role: u.role, action: "embed_origin.added", resource: "organization", resourceId: u.org_id!, meta: { origin: o } }); }
  catch (e) { msg = (e as Error).message; }
  back(msg);
}
export async function removeOriginAction(origin: string) {
  const u = await requireUser("merchant", "developers:manage"); await requireStepUp(u);
  await removeOrigin(u.org_id!, origin); await audit({ actorId: u.id, role: u.role, action: "embed_origin.removed", resource: "organization", resourceId: u.org_id!, meta: { origin } });
  back("Domaine retiré");
}
