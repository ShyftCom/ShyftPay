import { pullGet, connectPull, syncPull, TRACKING, type Puller, type Actor } from "./pull-sync";
import { IntegrationError } from "./integrations";

/**
 * Magento 2 / Adobe Commerce connector — PULL model through the REST API (UNVERIFIED AGAINST A LIVE SHOP: built from Magento's documented REST behaviour:
 * `{base}/rest/V1/...`, `Authorization: Bearer <integration access token>`, `searchCriteria[filter_groups][0][filters][0][field|value|condition_type]` filtering, and `GET /V1/shipments` returning `items[].tracks[]` with `track_number`, `title`, `carrier_code`).
 * The integration needs ONLY the resource "Sales > Operations > Orders > Actions > Ship/View Shipments" (Magento_Sales::shipment). The shipment payload is read but only the tracking fields are used or kept.
 * The Magento ORDER ENTITY ID (numeric, not the increment id) must equal the payment's `external_ref`.
 */
const auth = (key: string) => ({ authorization: `Bearer ${key}` });
const crit = (field: string, value: string | number, cond = "eq") => `searchCriteria[filter_groups][0][filters][0][field]=${field}&searchCriteria[filter_groups][0][filters][0][value]=${value}&searchCriteria[filter_groups][0][filters][0][condition_type]=${cond}`;
type Track = { track_number?: unknown; title?: unknown; carrier_code?: unknown };
/** Lenient: latest shipment first, latest track first; custom carriers carry their name in `title`. */
export function magentoTracking(json: unknown): { tracking: string; company: string } | null {
  const items = (json as { items?: unknown } | null)?.items; if (!Array.isArray(items)) return null;
  for (const it of [...items].reverse()) { const tracks = (it as { tracks?: unknown } | null)?.tracks; if (!Array.isArray(tracks)) continue;
    for (const t of [...tracks].reverse() as Track[]) { const n = String(t?.track_number ?? "").trim(); if (TRACKING.test(n)) { const title = String(t.title ?? "").trim(), code = String(t.carrier_code ?? "").trim(); return { tracking: n, company: title || (code && code !== "custom" ? code : "") }; } } }
  return null;
}
export const magentoPuller: Puller = {
  kind: "magento", label: "Magento", keyPattern: /^[A-Za-z0-9_-]{16,128}$/, keyHint: "Jeton d’accès invalide (jeton d’intégration Magento attendu)", headers: auth,
  async verify(base, key) {
    let r; try { r = await pullGet(`${base}/rest/V1/shipments?searchCriteria[pageSize]=1`, auth(key)); } catch { throw new IntegrationError("Boutique injoignable (vérifiez l’URL et l’API REST)"); }
    if (r.status === 401) throw new IntegrationError("Jeton refusé par Magento"); if (r.status === 403) throw new IntegrationError("Le jeton n’a pas la permission de lire les expéditions (Sales > Shipments)");
    if (r.status !== 200) throw new IntegrationError(`Réponse inattendue de Magento (HTTP ${r.status})`);
    if (!Array.isArray((r.json as { items?: unknown } | null)?.items)) throw new IntegrationError("Réponse inattendue de Magento (format)");
  },
  async poll(base, key, ref) {
    const r = await pullGet(`${base}/rest/V1/shipments?${crit("order_id", ref)}&searchCriteria[pageSize]=5`, auth(key)); if (r.status !== 200) return { status: r.status, found: null };
    return { status: 200, found: magentoTracking(r.json) };
  },
};
export const connectMagento = (a: Actor, siteUrl: string, token: string) => connectPull(magentoPuller, a, siteUrl, token);
export const syncMagento = (now = new Date()) => syncPull(magentoPuller, now);
