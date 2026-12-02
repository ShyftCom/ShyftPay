import { q } from "./db";
import { audit } from "./audit";
import { encrypt, decrypt } from "./crypto";
import { can } from "./rbac";
import { safeGetJson } from "./webhooks";
import { mapCarrier, attachShipment, IntegrationError } from "./integrations";
import { notifyOrg } from "./notify";

/**
 * PrestaShop connector — PULL model through PrestaShop's Webservice API (UNVERIFIED AGAINST A LIVE SHOP: built from the documented Webservice behaviour:
 * base `{shop}/api/`, key sent as the HTTP Basic username with an empty password, `output_format=JSON`, `filter[...]`/`display=[...]` query syntax, resources `order_carriers` and `carriers`).
 * PrestaShop has no stable signed outbound-webhook contract that I can rely on, so instead of inventing one ShyftPay polls, read-only, for the tracking number of orders it knows about.
 * Privacy/safety: needs a key with GET on `order_carriers` and `carriers` ONLY (no customer or address data is read); requests go through the SSRF-safe client to the base URL fixed at connection time;
 * order ids are numeric `external_ref` values, so no caller-controlled text reaches the URL path.
 */
type Fetcher = (url: string, headers: Record<string, string>) => Promise<{ status: number; json: unknown }>;
let fetcher: Fetcher = (u, h) => safeGetJson(u, h, 8000);
/** test hook */ export const __setPrestaFetch = (f: Fetcher | null) => { fetcher = f ?? ((u, h) => safeGetJson(u, h, 8000)); };
type Actor = { id: string; role: string; org_id: string | null };
const auth = (key: string) => ({ authorization: `Basic ${Buffer.from(`${key}:`).toString("base64")}` });

/** https base URL (a sub-directory such as https://example.dz/shop is kept); https only, except localhost. */
export function prestaBase(input: string): string | null {
  try { const u = new URL(input.trim()); const local = /^(localhost|127\.0\.0\.1)$/.test(u.hostname); if (!(u.protocol === "https:" || (local && u.protocol === "http:")) || u.search || u.hash) return null; if (!local && !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname)) return null; if (!/^(\/[A-Za-z0-9._~-]+)*\/?$/.test(u.pathname)) return null; return (u.origin + u.pathname.replace(/\/+$/, "")).toLowerCase(); } catch { return null; }
}
export async function connectPrestaShop(a: Actor, siteUrl: string, apiKey: string) {
  if (!a.org_id || !can(a.role, "developers:manage")) throw new IntegrationError("Action non autorisée");
  const base = prestaBase(siteUrl); if (!base) throw new IntegrationError("URL de la boutique invalide (https requis, exemple : https://boutique.example.dz)");
  if (!/^[A-Za-z0-9]{16,64}$/.test(apiKey)) throw new IntegrationError("Clé API invalide (32 caractères alphanumériques attendus)");
  let r: { status: number; json: unknown }; try { r = await fetcher(`${base}/api/?output_format=JSON`, auth(apiKey)); } catch { throw new IntegrationError("Boutique injoignable (vérifiez l’URL et que le Webservice est activé)"); }
  if (r.status === 401 || r.status === 403) throw new IntegrationError("Clé API refusée par PrestaShop"); if (r.status !== 200) throw new IntegrationError(`Réponse inattendue de PrestaShop (HTTP ${r.status})`);
  if (!JSON.stringify(r.json ?? "").includes("order_carriers")) throw new IntegrationError("La clé doit autoriser la lecture (GET) de « order_carriers » et « carriers »");
  const x = await q<{ id: string }>("insert into integrations(org_id,kind,external_id,secret_enc,created_by) values($1,'prestashop',$2,$3,$4) on conflict (kind,external_id) do update set secret_enc=excluded.secret_enc, active=true, last_error=null where integrations.org_id=excluded.org_id returning id", [a.org_id, base, encrypt(apiKey), a.id]);
  if (!x[0]) throw new IntegrationError("Cette boutique est déjà connectée à un autre compte");
  await audit({ actorId: a.id, role: a.role, action: "integration.connected", resource: "integration", resourceId: x[0].id, meta: { kind: "prestashop" } }); return x[0].id;
}

const arr = (v: unknown): Record<string, unknown>[] => Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : [];
/** Lenient parsing: PrestaShop JSON wraps lists under the resource name and sometimes returns `[]` for "no rows". */
export function trackingFrom(json: unknown): { tracking: string; carrierId: string | null } | null {
  const rows = arr((json as { order_carriers?: unknown } | null)?.order_carriers); for (const r of [...rows].reverse()) { const t = String(r.tracking_number ?? "").trim(); if (/^[\w\-./ ]{3,60}$/.test(t)) return { tracking: t, carrierId: /^\d{1,10}$/.test(String(r.id_carrier ?? "")) ? String(r.id_carrier) : null }; }
  return null;
}
const nameFrom = (json: unknown) => { const j = json as { carrier?: { name?: unknown }; carriers?: { name?: unknown }[] } | null; return String(j?.carrier?.name ?? j?.carriers?.[0]?.name ?? ""); };

const POLL_BATCH = 20, MAX_AGE_DAYS = 14;
export const PRESTA_INTERVAL_SEC = 300;
/** One sync pass over all active PrestaShop connections. Each order is polled at most once per hour and for at most 14 days. Idempotent: a tracking number is attached once. */
export async function syncPrestaShop(now = new Date()) {
  const out = { polled: 0, attached: 0, failed: 0 }; const bucket = now.toISOString().slice(0, 13);
  const igs = await q<{ id: string; org_id: string; external_id: string; secret_enc: string; created_by: string | null }>("select id,org_id,external_id,secret_enc,created_by from integrations where kind='prestashop' and active");
  for (const ig of igs) {
    let key = ""; try { key = decrypt(ig.secret_enc); } catch { continue; }
    const cands = await q<{ id: string; ref: string }>("select p.id, p.external_ref ref from payments p join orders o on o.payment_id=p.id where p.org_id=$1 and p.status in ('succeeded','partially_refunded') and p.external_ref ~ '^[0-9]{1,10}$' and o.status='awaiting_shipment' and p.created_at > $3::timestamptz - ($4 || ' days')::interval and not exists (select 1 from shipments s where s.order_id=o.id) and not exists (select 1 from integration_events e where e.integration_id=$2 and e.event_id='ps-poll:'||p.id||':'||$5) order by p.created_at limit $6", [ig.org_id, ig.id, now.toISOString(), String(MAX_AGE_DAYS), bucket, POLL_BATCH]);
    for (const c of cands) {
      await q("insert into integration_events(integration_id,event_id,topic,outcome) values($1,$2,'poll','polled') on conflict do nothing", [ig.id, `ps-poll:${c.id}:${bucket}`]); out.polled++;
      try {
        const r = await fetcher(`${ig.external_id}/api/order_carriers?filter[id_order]=[${c.ref}]&display=[id_order,id_carrier,tracking_number]&output_format=JSON`, auth(key));
        if (r.status === 401 || r.status === 403) { await q("update integrations set active=false, last_error='auth', last_error_at=now() where id=$1", [ig.id]); await notifyOrg(ig.org_id, { category: "account", template: "staff_alert", data: { title: "PrestaShop : clé API refusée", body: "La connexion a été désactivée. Reconnectez la boutique avec une clé valide." }, url: "/dashboard/integrations", dedupeKey: `ps-auth:${ig.id}`, inApp: { title: "PrestaShop : clé API refusée" } }); break; }
        if (r.status !== 200) { out.failed++; await q("update integrations set last_error=$2, last_error_at=now() where id=$1", [ig.id, `http_${r.status}`]); continue; }
        const t = trackingFrom(r.json); if (!t) continue;
        let company = ""; if (t.carrierId) { try { const cr = await fetcher(`${ig.external_id}/api/carriers/${t.carrierId}?display=[name]&output_format=JSON`, auth(key)); if (cr.status === 200) company = nameFrom(cr.json); } catch { /* carrier name is optional */ } }
        const res = await attachShipment(ig, c.ref, company || "Autre", t.tracking); if (res.outcome === "shipment_created") out.attached++;
        await q("update integrations set last_event_at=now(), last_error=null where id=$1", [ig.id]);
      } catch (e) { out.failed++; await q("update integrations set last_error=$2, last_error_at=now() where id=$1", [ig.id, e instanceof Error ? e.constructor.name : "error"]); }
    }
  }
  return out;
}
void mapCarrier;
