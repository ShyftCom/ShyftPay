"use server";
import { redirect } from "next/navigation";
import { requireUser, requireStepUp } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { createApiKey, revokeApiKey, rollApiKey } from "@/lib/apikeys";
import { createEndpoint, rotateEndpointSecret, retryDelivery as retryD, emitEvent } from "@/lib/webhooks";
import { q } from "@/lib/db";

export type SecretState = { error?: string; secret?: string; label?: string } | null;
const guard = async (sensitive = true) => { const u = await requireUser("merchant", "developers:manage"); if (sensitive) await requireStepUp(u); return u; };
const fail = (e: unknown): SecretState => ({ error: (e as Error).message });
const back = () => redirect("/dashboard/developers");

export async function createKey(_p: SecretState, fd: FormData): Promise<SecretState> {
  const u = await guard();
  try {
    const kind = fd.get("kind") === "restricted" ? "restricted" : "secret";
    const k = await createApiKey({ orgId: u.org_id!, userId: u.id, name: String(fd.get("name") ?? ""), kind, scopes: fd.getAll("scopes").map(String), expiresInDays: Number(fd.get("days")) || undefined });
    await audit({ actorId: u.id, role: u.role, action: "api_key.created", resource: "api_key", resourceId: k.id, meta: { kind } });
    return { secret: k.secret, label: "Clé API" };
  } catch (e) { return fail(e); }
}
export async function rollKey(id: string, _p: SecretState, _fd: FormData): Promise<SecretState> {
  const u = await guard();
  try { const k = await rollApiKey(u.org_id!, u.id, id); await audit({ actorId: u.id, role: u.role, action: "api_key.rolled", resource: "api_key", resourceId: id, meta: { new: k.id } }); return { secret: k.secret, label: "Nouvelle clé (l’ancienne reste valide 24 h)" }; }
  catch (e) { return fail(e); }
}
export async function revokeKey(id: string) {
  const u = await guard(); await revokeApiKey(u.org_id!, id);
  await audit({ actorId: u.id, role: u.role, action: "api_key.revoked", resource: "api_key", resourceId: id }); back();
}
export async function addEndpoint(_p: SecretState, fd: FormData): Promise<SecretState> {
  const u = await guard();
  try {
    const e = await createEndpoint(u.org_id!, String(fd.get("url") ?? "").trim(), fd.getAll("events").map(String));
    await audit({ actorId: u.id, role: u.role, action: "webhook_endpoint.created", resource: "webhook_endpoint", resourceId: e.id });
    return { secret: e.secret, label: "Secret de signature" };
  } catch (e) { return fail(e); }
}
export async function rotateSecret(id: string, _p: SecretState, _fd: FormData): Promise<SecretState> {
  const u = await guard();
  try { const s = await rotateEndpointSecret(u.org_id!, id); await audit({ actorId: u.id, role: u.role, action: "webhook_endpoint.secret_rotated", resource: "webhook_endpoint", resourceId: id }); return { secret: s, label: "Nouveau secret (l’ancien reste valide 24 h)" }; }
  catch (e) { return fail(e); }
}
export async function toggleEndpoint(id: string) {
  const u = await guard(false);
  await q("update webhook_endpoints set enabled = not enabled where id=$1 and org_id=$2", [id, u.org_id]);
  await audit({ actorId: u.id, role: u.role, action: "webhook_endpoint.toggled", resource: "webhook_endpoint", resourceId: id }); back();
}
export async function testEndpoint(id: string) {
  const u = await guard(false);
  const ok = await q("select 1 from webhook_endpoints where id=$1 and org_id=$2 and enabled", [id, u.org_id]);
  if (ok.length) await emitEvent(u.org_id!, "ping", { message: "Événement de test ShyftPay" }, undefined, id);
  back();
}
export async function retryDelivery(id: string) {
  const u = await guard(false); try { await retryD(u.org_id!, id); } catch { /* not found */ } back();
}
