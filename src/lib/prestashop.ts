import { pullGet, connectPull, syncPull, storeBase, __setPullFetch, TRACKING, type Puller, type Actor } from "./pull-sync";
import { IntegrationError } from "./integrations";

/**
 * PrestaShop connector — PULL model through PrestaShop's Webservice API (UNVERIFIED AGAINST A LIVE SHOP: built from the documented Webservice behaviour:
 * base `{shop}/api/`, key sent as the HTTP Basic username with an empty password, `output_format=JSON`, `filter[...]`/`display=[...]` query syntax, resources `order_carriers` and `carriers`).
 * PrestaShop has no stable signed outbound-webhook contract that I can rely on, so instead of inventing one ShyftPay polls, read-only. The key needs GET on `order_carriers` and `carriers` ONLY (no customer/address data is read).
 */
export const prestaBase = storeBase; export const __setPrestaFetch = __setPullFetch;
const auth = (key: string) => ({ authorization: `Basic ${Buffer.from(`${key}:`).toString("base64")}` });
const arr = (v: unknown): Record<string, unknown>[] => Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : [];
/** Lenient parsing: PrestaShop JSON wraps lists under the resource name and sometimes returns `[]` for "no rows". */
export function trackingFrom(json: unknown): { tracking: string; carrierId: string | null } | null {
  const rows = arr((json as { order_carriers?: unknown } | null)?.order_carriers); for (const r of [...rows].reverse()) { const t = String(r.tracking_number ?? "").trim(); if (TRACKING.test(t)) return { tracking: t, carrierId: /^\d{1,10}$/.test(String(r.id_carrier ?? "")) ? String(r.id_carrier) : null }; }
  return null;
}
const nameFrom = (json: unknown) => { const j = json as { carrier?: { name?: unknown }; carriers?: { name?: unknown }[] } | null; return String(j?.carrier?.name ?? j?.carriers?.[0]?.name ?? ""); };

export const prestaPuller: Puller = {
  kind: "prestashop", label: "PrestaShop", keyPattern: /^[A-Za-z0-9]{16,64}$/, keyHint: "Clé API invalide (32 caractères alphanumériques attendus)", headers: auth,
  async verify(base, key) {
    let r; try { r = await pullGet(`${base}/api/?output_format=JSON`, auth(key)); } catch { throw new IntegrationError("Boutique injoignable (vérifiez l’URL et que le Webservice est activé)"); }
    if (r.status === 401 || r.status === 403) throw new IntegrationError("Clé API refusée par PrestaShop"); if (r.status !== 200) throw new IntegrationError(`Réponse inattendue de PrestaShop (HTTP ${r.status})`);
    if (!JSON.stringify(r.json ?? "").includes("order_carriers")) throw new IntegrationError("La clé doit autoriser la lecture (GET) de « order_carriers » et « carriers »");
  },
  async poll(base, key, ref) {
    const r = await pullGet(`${base}/api/order_carriers?filter[id_order]=[${ref}]&display=[id_order,id_carrier,tracking_number]&output_format=JSON`, auth(key)); if (r.status !== 200) return { status: r.status, found: null };
    const t = trackingFrom(r.json); if (!t) return { status: 200, found: null };
    let company = ""; if (t.carrierId) { try { const cr = await pullGet(`${base}/api/carriers/${t.carrierId}?display=[name]&output_format=JSON`, auth(key)); if (cr.status === 200) company = nameFrom(cr.json); } catch { /* carrier name is optional */ } }
    return { status: 200, found: { tracking: t.tracking, company } };
  },
};
export const connectPrestaShop = (a: Actor, siteUrl: string, apiKey: string) => connectPull(prestaPuller, a, siteUrl, apiKey);
export const syncPrestaShop = (now = new Date()) => syncPull(prestaPuller, now);
