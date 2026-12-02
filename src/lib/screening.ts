import { q } from "./db";
import { audit } from "./audit";
import { decrypt } from "./crypto";
import { isEnc } from "./kyb";
import { makeOpenSanctions } from "./screening-opensanctions";

type Actor = { id: string; role: string };
export type Match = { list: string; name: string; score: number };
export interface ScreeningProvider { name: string; sandbox: boolean; screen(name: string): Promise<{ status: "clear" | "potential_match"; matches: Match[] }> }

/** SANDBOX ONLY: a tiny synthetic list for exercising the workflow. It is NOT a sanctions list and its "clear" results mean nothing. */
const SYNTHETIC = ["TEST SANCTIONED PERSON", "ACME SHELL TRADING LLC", "JOHN DOE TERRORIST", "SANDBOX BLOCKED ENTITY"];
const tokens = (s: string) => new Set(s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().split(/[^A-Z0-9]+/).filter((t) => t.length > 1));
export const similarity = (a: string, b: string) => { const A = tokens(a), B = tokens(b); if (!A.size || !B.size) return 0; let i = 0; for (const t of A) if (B.has(t)) i++; return i / (A.size + B.size - i); };
export const sandboxProvider: ScreeningProvider = {
  name: "sandbox-synthetic", sandbox: true,
  async screen(name) { const matches = SYNTHETIC.map((n) => ({ list: "SYNTHETIC-TEST", name: n, score: Math.round(similarity(name, n) * 100) / 100 })).filter((m) => m.score >= 0.6); return { status: matches.length ? "potential_match" : "clear", matches }; },
};
/** No real provider is wired: production must plug in an authorized screening vendor. Until then results are 'not_configured', never 'clear'. */
export function getProvider(): ScreeningProvider | null {
  const p = process.env.SCREENING_PROVIDER ?? (process.env.NODE_ENV === "production" ? "" : "sandbox");
  if (p === "sandbox") return sandboxProvider;
  if (p === "opensanctions" && process.env.OPENSANCTIONS_API_KEY) { return makeOpenSanctions({ apiKey: process.env.OPENSANCTIONS_API_KEY, baseUrl: process.env.OPENSANCTIONS_URL, dataset: process.env.OPENSANCTIONS_DATASET, threshold: process.env.OPENSANCTIONS_THRESHOLD ? Number(process.env.OPENSANCTIONS_THRESHOLD) : undefined }); }
  return null;
}

const val = (a: Record<string, unknown>, k: string) => { const v = a[k]; if (v === undefined || v === null) return ""; try { return String(isEnc(v) ? decrypt((v as string).slice(4)) : v).trim(); } catch { return ""; } };
export function subjectsFrom(a: Record<string, unknown>): { name: string; role: string }[] {
  const out: { name: string; role: string }[] = []; const push = (name: string, role: string) => { if (name && !out.some((o) => o.name.toLowerCase() === name.toLowerCase())) out.push({ name, role }); };
  push(val(a, "legal_name"), "business"); push(val(a, "trade_name"), "business"); push(`${val(a, "first_name")} ${val(a, "last_name")}`.trim(), "representative");
  for (const line of val(a, "ubo_list").split("\n")) { const n = line.split(/[,;%\d]/)[0].trim(); if (n.length > 2) push(n, "beneficial_owner"); }
  return out.slice(0, 15);
}
/** Idempotent per submission: re-screens only names without a result. */
export async function screenOrg(orgId: string, answers: Record<string, unknown>, actor: Actor) {
  const prov = getProvider(); const created: string[] = [];
  for (const s of subjectsFrom(answers)) {
    if ((await q("select 1 from screenings where org_id=$1 and lower(subject_name)=lower($2) and status<>'not_configured'", [orgId, s.name])).length) continue;
    // provider outage/timeouts must never read as "clear": the subject stays "not_configured" (a KYB blocker) and is re-screened later
    const r = prov ? await prov.screen(s.name).catch(() => ({ status: "not_configured" as const, matches: [] as Match[] })) : { status: "not_configured" as const, matches: [] as Match[] };
    await q("delete from screenings where org_id=$1 and lower(subject_name)=lower($2) and status='not_configured'", [orgId, s.name]);
    created.push((await q<{ id: string }>("insert into screenings(org_id,subject_name,subject_role,provider,sandbox,status,matches) values($1,$2,$3,$4,$5,$6,$7) returning id", [orgId, s.name, s.role, prov?.name ?? "none", prov?.sandbox ?? true, r.status, JSON.stringify(r.matches)]))[0].id);
  }
  await audit({ actorId: actor.id, role: actor.role, action: "compliance.screened", resource: "organization", resourceId: orgId, meta: { count: created.length, provider: prov?.name ?? "none" } });
  return created;
}
export async function resolveScreening(actor: Actor, id: string, outcome: "false_positive" | "confirmed_match", note: string) {
  if (note.trim().length < 5) throw new Error("Justification requise (5 caractères min.)");
  const r = await q<{ org_id: string }>("update screenings set status=$2, note=$3, reviewed_by=$4, reviewed_at=now() where id=$1 and status='potential_match' returning org_id", [id, outcome, note.trim(), actor.id]);
  if (!r.length) throw new Error("Résultat introuvable ou déjà traité");
  if (outcome === "confirmed_match") await q("update organizations set status='restricted' where id=$1", [r[0].org_id]);
  await audit({ actorId: actor.id, role: actor.role, action: `compliance.screening_${outcome}`, resource: "screening", resourceId: id });
}
/** Reasons that must block verification (checked by the KYB decision). */
export async function screeningBlockers(orgId: string, requireClear: boolean) {
  const rows = await q<{ status: string; n: string }>("select status,count(*) n from screenings where org_id=$1 group by status", [orgId]); const c = (s: string) => Number(rows.find((r) => r.status === s)?.n ?? 0); const out: string[] = [];
  if (c("potential_match")) out.push("correspondance(s) de screening à traiter"); if (c("confirmed_match")) out.push("correspondance confirmée");
  if (requireClear && (c("clear") + c("false_positive") === 0 || c("not_configured"))) out.push("screening sanctions/PEP non réalisé (fournisseur requis)");
  return out;
}
