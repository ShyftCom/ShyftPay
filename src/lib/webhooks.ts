import { tracedLoop, bg } from "./telemetry";
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { q, type Tx } from "./db";
import { encrypt, decrypt } from "./crypto";

export const EVENT_TYPES = ["payment.succeeded", "payment.failed", "payment.requires_authentication", "refund.created", "order.delivered", "dispute.opened", "dispute.resolved", "settlement.confirmed", "invoice.finalized", "invoice.paid", "subscription.past_due", "transfer.completed", "transfer.failed", "card.transaction", "ping"] as const;
export const BACKOFF_SECONDS = [5, 30, 120, 600, 3600, 21600]; // after failed attempt n -> wait BACKOFF[n-1]
export const MAX_ATTEMPTS = 7; // then dead-lettered

// ---------- SSRF policy ----------
function expandV6(ip: string): number[] | null {
  const m4 = /^(.*:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(ip); // embedded dotted IPv4 (::ffff:127.0.0.1)
  if (m4) { const [a, b, c, d] = m4.slice(2).map(Number); if ([a, b, c, d].some((x) => x > 255)) return null; ip = `${m4[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`; }
  const [head, tail] = ip.split("::"); if (ip.split("::").length > 2) return null;
  const h = head ? head.split(":") : [], t = tail !== undefined && tail ? tail.split(":") : [];
  const fill = tail === undefined ? 0 : 8 - h.length - t.length; if (fill < 0) return null;
  const parts = [...h, ...Array(fill).fill("0"), ...t]; if (parts.length !== 8) return null;
  const n = parts.map((p) => parseInt(p, 16)); return n.some((x) => Number.isNaN(x)) ? null : n;
}
export function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b, c] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 0 && c === 0) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  if (net.isIPv6(ip)) {
    const g = expandV6(ip.toLowerCase().replace(/%.*$/, "")); if (!g) return true;
    if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return isPrivateIp(`${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`);
    if (g.every((x) => x === 0) || (g.slice(0, 7).every((x) => x === 0) && g[7] === 1)) return true;
    return (g[0] & 0xfe00) === 0xfc00 || (g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xff00) === 0xff00 || g[0] === 0x64 && g[1] === 0xff9b || (g[0] === 0x2001 && g[1] === 0xdb8);
  }
  return true;
}
const isLoopback = (ip: string) => ip === "::1" || (net.isIPv4(ip) && ip.startsWith("127."));
/** Dev-only convenience: loopback targets (local receivers). Never in production, never other private ranges. */
const loopbackAllowed = () => process.env.NODE_ENV !== "production" && (process.env.NODE_ENV === "development" || process.env.WEBHOOK_ALLOW_LOOPBACK === "1");
const blocked = (ip: string) => isPrivateIp(ip) && !(isLoopback(ip) && loopbackAllowed());

export async function validateWebhookUrl(raw: string): Promise<string> {
  let u: URL; try { u = new URL(raw); } catch { throw new Error("URL invalide"); }
  if (u.username || u.password) throw new Error("Identifiants dans l’URL interdits");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  const local = host === "localhost" || isLoopback(host);
  if (u.protocol !== "https:" && !(u.protocol === "http:" && local && loopbackAllowed())) throw new Error("HTTPS requis");
  if (raw.length > 500) throw new Error("URL trop longue");
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.promises.lookup(host, { all: true }).catch(() => { throw new Error("Hôte non résolvable"); });
  if (!addrs.length || addrs.some((a) => blocked(a.address))) throw new Error("Adresse de destination non autorisée");
  return u.toString();
}

const pinnedLookup = (() => ((hostname: string, opts: dns.LookupOptions, cb: (...a: unknown[]) => void) => {
  dns.lookup(hostname, { all: true, family: opts.family }, (err, addrs) => {
    if (err) return cb(err);
    if (!addrs.length || addrs.some((a) => blocked(a.address))) return cb(new Error("blocked destination address"));
    return opts.all ? cb(null, addrs) : cb(null, addrs[0].address, addrs[0].family);
  });
}) as unknown as net.LookupFunction)();
/** GET returning parsed JSON with the same SSRF policy (DNS-pinned, no private addresses, no redirects, https only unless loopback is allowed), a hard size cap and a timeout. Used by pull-style connectors. */
export function safeGetJson(url: string, headers: Record<string, string>, timeoutMs = 8000, maxBytes = 512 * 1024): Promise<{ status: number; json: unknown }> {
  return new Promise((resolve, reject) => {
    let u: URL; try { u = new URL(url); } catch { return reject(new Error("URL invalide")); }
    const local = u.hostname === "localhost" || isLoopback(u.hostname.replace(/^\[|\]$/g, ""));
    if (u.username || u.password || (u.protocol !== "https:" && !(u.protocol === "http:" && local && loopbackAllowed()))) return reject(new Error("HTTPS requis"));
    const lit = u.hostname.replace(/^\[|\]$/g, ""); if (net.isIP(lit) && blocked(lit)) return reject(new Error("blocked destination address"));
    const req = (u.protocol === "https:" ? https : http).request(u, { method: "GET", lookup: pinnedLookup, timeout: timeoutMs, headers: { ...headers, accept: "application/json", "user-agent": "ShyftPay-Sync/1.0" } }, (res) => {
      const chunks: Buffer[] = []; let n = 0;
      res.on("data", (c: Buffer) => { n += c.length; if (n > maxBytes) { req.destroy(new Error("response too large")); return; } chunks.push(c); });
      res.on("end", () => { let json: unknown = null; try { json = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { /* not JSON */ } resolve({ status: res.statusCode ?? 0, json }); });
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error("timeout"))); req.on("error", reject); req.end();
  });
}

/** POST with DNS-pinned validation (defeats rebinding): the connection only uses an address that passed the policy. No redirects. */
export function safeSend(url: string, body: string, headers: Record<string, string>, timeoutMs = 8000): Promise<{ status: number }> {
  return new Promise((resolve, reject) => {
    const u = new URL(url); const mod = u.protocol === "https:" ? https : http;
    const lit = u.hostname.replace(/^\[|\]$/g, ""); // node skips DNS (and our lookup hook) for IP literals, so check them here
    if (net.isIP(lit) && blocked(lit)) return reject(new Error("blocked destination address"));
    const lookup = ((hostname: string, opts: dns.LookupOptions, cb: (...a: unknown[]) => void) => {
      dns.lookup(hostname, { all: true, family: opts.family }, (err, addrs) => {
        if (err) return cb(err);
        if (!addrs.length || addrs.some((a) => blocked(a.address))) return cb(new Error("blocked destination address"));
        return opts.all ? cb(null, addrs) : cb(null, addrs[0].address, addrs[0].family);
      });
    }) as unknown as net.LookupFunction;
    const req = mod.request(u, { method: "POST", lookup, timeout: timeoutMs, headers: { ...headers, "content-type": "application/json", "content-length": Buffer.byteLength(body), "user-agent": "ShyftPay-Webhooks/1.0" } }, (res) => {
      res.resume(); res.on("end", () => resolve({ status: res.statusCode ?? 0 })); res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error("timeout"))); req.on("error", reject); req.end(body);
  });
}

// ---------- signing (Stripe-style: t=<unix>,v1=<hmac>) ----------
export const sign = (secret: string, t: number, body: string) => createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
export const signatureHeader = (secrets: string[], body: string, t = Math.floor(Date.now() / 1000)) => `t=${t},${secrets.map((s) => `v1=${sign(s, t, body)}`).join(",")}`;
/** Receiver-side verification: checks HMAC (constant time) and timestamp tolerance to stop replays. */
export function verifySignature(header: string, body: string, secret: string, toleranceSec = 300, nowMs = Date.now()) {
  const parts = header.split(",").map((p) => p.split("=") as [string, string]);
  const t = Number(parts.find(([k]) => k === "t")?.[1]); if (!Number.isFinite(t) || Math.abs(nowMs / 1000 - t) > toleranceSec) return false;
  const exp = Buffer.from(sign(secret, t, body));
  return parts.filter(([k]) => k === "v1").some(([, v]) => { const g = Buffer.from(v ?? ""); return g.length === exp.length && timingSafeEqual(g, exp); });
}
export const newWebhookSecret = () => `whsec_${randomBytes(24).toString("base64url")}`;

// ---------- endpoints ----------
export async function createEndpoint(orgId: string, url: string, events: string[]) {
  const count = (await q<{ n: string }>("select count(*) n from webhook_endpoints where org_id=$1 and enabled", [orgId]))[0].n;
  if (Number(count) >= 10) throw new Error("Maximum 10 endpoints actifs");
  const ev = events.length ? events : ["*"];
  if (ev.some((e) => e !== "*" && !(EVENT_TYPES as readonly string[]).includes(e))) throw new Error("Type d’événement invalide");
  const clean = await validateWebhookUrl(url); const secret = newWebhookSecret();
  const id = (await q<{ id: string }>("insert into webhook_endpoints(org_id,url,events,secret_enc) values($1,$2,$3,$4) returning id", [orgId, clean, ev, encrypt(secret)]))[0].id;
  return { id, secret };
}
/** Rotation keeps the previous secret valid for 24h (receivers verify against either) so deploys don't drop events. */
export async function rotateEndpointSecret(orgId: string, id: string) {
  const secret = newWebhookSecret();
  const r = await q("update webhook_endpoints set prev_secret_enc=secret_enc, prev_expires_at=now()+interval '24 hours', secret_enc=$3 where id=$1 and org_id=$2 returning id", [id, orgId, encrypt(secret)]);
  if (!r.length) throw new Error("Endpoint introuvable");
  return secret;
}

// ---------- outbox ----------
/** Writes the event and its delivery rows in the caller's transaction (transactional outbox). */
export async function emitEvent(orgId: string, type: (typeof EVENT_TYPES)[number], object: Record<string, unknown>, tx?: Tx, onlyEndpoint?: string) {
  const id = `evt_${randomBytes(12).toString("hex")}`;
  const payload = { id, type, created: Math.floor(Date.now() / 1000), livemode: false, data: { object } };
  await q("insert into webhook_events(id,org_id,type,payload) values($1,$2,$3,$4)", [id, orgId, type, JSON.stringify(payload)], tx);
  await q(`insert into webhook_deliveries(event_id,endpoint_id) select $1, e.id from webhook_endpoints e where e.org_id=$2 and e.enabled and (($3::uuid is not null and e.id=$3) or ($3::uuid is null and ('*'=any(e.events) or $4=any(e.events))))`, [id, orgId, onlyEndpoint ?? null, type], tx);
  return id;
}

// ---------- delivery ----------
export async function attempt(deliveryId: string) {
  const d = (await q<{ id: string; attempts: number; status: string; url: string; enabled: boolean; secret_enc: string; prev_secret_enc: string | null; prev_expires_at: string | null; payload: unknown; event_id: string }>(
    `select d.id,d.attempts,d.status,d.event_id,e.url,e.enabled,e.secret_enc,e.prev_secret_enc,e.prev_expires_at,ev.payload from webhook_deliveries d join webhook_endpoints e on e.id=d.endpoint_id join webhook_events ev on ev.id=d.event_id where d.id=$1`, [deliveryId]))[0];
  if (!d || d.status !== "pending") return null;
  const n = d.attempts + 1; let code: number | null = null, err: string | null = null;
  if (!d.enabled) err = "endpoint disabled";
  else {
    const body = JSON.stringify(d.payload);
    const secrets = [decrypt(d.secret_enc)]; if (d.prev_secret_enc && d.prev_expires_at && new Date(d.prev_expires_at) > new Date()) secrets.push(decrypt(d.prev_secret_enc));
    try {
      code = (await safeSend(d.url, body, { "shyftpay-signature": signatureHeader(secrets, body), "shyftpay-event-id": d.event_id, "shyftpay-delivery-attempt": String(n) })).status;
      if (code < 200 || code >= 300) err = `HTTP ${code}`;
    } catch (e) { err = String((e as Error).message).slice(0, 200); }
  }
  if (!err) { await q("update webhook_deliveries set status='succeeded',attempts=$2,response_code=$3,error=null,last_attempt_at=now() where id=$1", [d.id, n, code]); return "succeeded" as const; }
  if (n >= MAX_ATTEMPTS || !d.enabled) { await q("update webhook_deliveries set status='dead',attempts=$2,response_code=$3,error=$4,last_attempt_at=now() where id=$1", [d.id, n, code, err]); return "dead" as const; }
  await q("update webhook_deliveries set attempts=$2,response_code=$3,error=$4,last_attempt_at=now(),next_attempt_at=now()+make_interval(secs=>$5) where id=$1", [d.id, n, code, err, BACKOFF_SECONDS[n - 1]]);
  return "retry" as const;
}
async function _dispatchDue(limit = 10) {
  // lease rows for 60s so a slow/crashed worker doesn't double-send immediately
  const rows = await q<{ id: string }>("update webhook_deliveries set next_attempt_at=now()+interval '60 seconds' where id in (select id from webhook_deliveries where status='pending' and next_attempt_at<=now() order by next_attempt_at limit $1 for update skip locked) returning id", [limit]);
  for (const r of rows) await attempt(r.id).catch(() => undefined);
  return rows.length;
}
export async function retryDelivery(orgId: string, id: string) {
  const r = await q("update webhook_deliveries set status='pending',attempts=0,next_attempt_at=now(),error=null where id=$1 and endpoint_id in (select id from webhook_endpoints where org_id=$2) and status<>'succeeded' returning id", [id, orgId]);
  if (!r.length) throw new Error("Livraison introuvable");
}
export const dispatchDue = tracedLoop("job.webhook_dispatch", _dispatchDue);
