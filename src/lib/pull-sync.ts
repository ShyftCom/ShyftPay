import { q } from "./db";
import { audit } from "./audit";
import { encrypt, decrypt } from "./crypto";
import { can } from "./rbac";
import { safeGetJson } from "./webhooks";
import { attachShipment, IntegrationError } from "./integrations";
import { notifyOrg } from "./notify";

/**
 * Shared engine for PULL-style store connectors (PrestaShop, Magento): the platform has no webhook contract we can rely on, so ShyftPay polls the shop read-only for the tracking number of orders it already knows.
 * Guarantees: all requests go through the SSRF-safe client to the base URL fixed at connection time; only numeric `external_ref` values reach URLs; each order is polled at most once per hour for 14 days (20 per shop per pass);
 * a rejected credential disables the connection and notifies the merchant once; other errors are recorded in `last_error`; a tracking number is attached once (idempotent).
 */
export type Reply = { status: number; json: unknown };
export type Fetcher = (url: string, headers: Record<string, string>) => Promise<Reply>;
const real: Fetcher = (u, h) => safeGetJson(u, h, 8000);
let fetcher: Fetcher = real;
/** test hook */ export const __setPullFetch = (f: Fetcher | null) => { fetcher = f ?? real; };
export const pullGet: Fetcher = (u, h) => fetcher(u, h);

export type Actor = { id: string; role: string; org_id: string | null };
export type Puller = {
  kind: "prestashop" | "magento"; label: string; keyPattern: RegExp; keyHint: string;
  headers(key: string): Record<string, string>;
  /** Cheap authenticated request proving the credential works and has the needed permissions. Throws IntegrationError with a user-facing message. */
  verify(base: string, key: string): Promise<void>;
  /** Looks up tracking for one order. status 401/403 = credential rejected. */
  poll(base: string, key: string, ref: string): Promise<{ status: number; found: { tracking: string; company: string } | null }>;
};

/** https base URL (a sub-directory such as https://example.dz/shop is kept); https only, except localhost; no query/fragment/odd path characters. */
export function storeBase(input: string): string | null {
  try { const u = new URL(input.trim()); const local = /^(localhost|127\.0\.0\.1)$/.test(u.hostname); if (!(u.protocol === "https:" || (local && u.protocol === "http:")) || u.search || u.hash) return null; if (!local && !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname)) return null; if (!/^(\/[A-Za-z0-9._~-]+)*\/?$/.test(u.pathname)) return null; return (u.origin + u.pathname.replace(/\/+$/, "")).toLowerCase(); } catch { return null; }
}
export async function connectPull(p: Puller, a: Actor, siteUrl: string, key: string) {
  if (!a.org_id || !can(a.role, "developers:manage")) throw new IntegrationError("Action non autorisée");
  const base = storeBase(siteUrl); if (!base) throw new IntegrationError("URL de la boutique invalide (https requis, exemple : https://boutique.example.dz)");
  if (!p.keyPattern.test(key)) throw new IntegrationError(p.keyHint);
  await p.verify(base, key);
  const x = await q<{ id: string }>("insert into integrations(org_id,kind,external_id,secret_enc,created_by) values($1,$2,$3,$4,$5) on conflict (kind,external_id) do update set secret_enc=excluded.secret_enc, active=true, last_error=null where integrations.org_id=excluded.org_id returning id", [a.org_id, p.kind, base, encrypt(key), a.id]);
  if (!x[0]) throw new IntegrationError("Cette boutique est déjà connectée à un autre compte");
  await audit({ actorId: a.id, role: a.role, action: "integration.connected", resource: "integration", resourceId: x[0].id, meta: { kind: p.kind } }); return x[0].id;
}

const POLL_BATCH = 20, MAX_AGE_DAYS = 14;
export const PULL_INTERVAL_SEC = 300;
export async function syncPull(p: Puller, now = new Date()) {
  const out = { polled: 0, attached: 0, failed: 0 }; const bucket = now.toISOString().slice(0, 13);
  const igs = await q<{ id: string; org_id: string; external_id: string; secret_enc: string; created_by: string | null }>("select id,org_id,external_id,secret_enc,created_by from integrations where kind=$1 and active", [p.kind]);
  for (const ig of igs) {
    let key = ""; try { key = decrypt(ig.secret_enc); } catch { continue; }
    const cands = await q<{ id: string; ref: string }>("select p.id, p.external_ref ref from payments p join orders o on o.payment_id=p.id where p.org_id=$1 and p.status in ('succeeded','partially_refunded') and p.external_ref ~ '^[0-9]{1,10}$' and o.status='awaiting_shipment' and p.created_at > $3::timestamptz - ($4 || ' days')::interval and not exists (select 1 from shipments s where s.order_id=o.id) and not exists (select 1 from integration_events e where e.integration_id=$2 and e.event_id=$7||'-poll:'||p.id||':'||$5) order by p.created_at limit $6", [ig.org_id, ig.id, now.toISOString(), String(MAX_AGE_DAYS), bucket, POLL_BATCH, p.kind]);
    for (const c of cands) {
      await q("insert into integration_events(integration_id,event_id,topic,outcome) values($1,$2,'poll','polled') on conflict do nothing", [ig.id, `${p.kind}-poll:${c.id}:${bucket}`]); out.polled++;
      try {
        const r = await p.poll(ig.external_id, key, c.ref);
        if (r.status === 401 || r.status === 403) { await q("update integrations set active=false, last_error='auth', last_error_at=now() where id=$1", [ig.id]); await notifyOrg(ig.org_id, { category: "account", template: "staff_alert", data: { title: `${p.label} : accès refusé`, body: "La connexion a été désactivée. Reconnectez la boutique avec une clé valide." }, url: "/dashboard/integrations", dedupeKey: `${p.kind}-auth:${ig.id}`, inApp: { title: `${p.label} : accès refusé` } }); break; }
        if (r.status !== 200) { out.failed++; await q("update integrations set last_error=$2, last_error_at=now() where id=$1", [ig.id, `http_${r.status}`]); continue; }
        if (!r.found) continue;
        const res = await attachShipment(ig, c.ref, r.found.company || "Autre", r.found.tracking); if (res.outcome === "shipment_created") out.attached++;
        await q("update integrations set last_event_at=now(), last_error=null where id=$1", [ig.id]);
      } catch (e) { out.failed++; await q("update integrations set last_error=$2, last_error_at=now() where id=$1", [ig.id, e instanceof Error ? e.constructor.name : "error"]); }
    }
  }
  return out;
}
export const TRACKING = /^[\w\-./ ]{3,60}$/;
