// ShyftPay Node client (SANDBOX API). Zero dependencies; Node 18+. Server-side only: never ship your secret key to a browser.
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

export class ShyftPayError extends Error {
  constructor(message, { status, type, requestId } = {}) { super(message); this.name = "ShyftPayError"; this.status = status; this.type = type; this.requestId = requestId; }
}

export default class ShyftPay {
  /** @param {string} secretKey sk_test_… @param {{baseUrl?: string, timeoutMs?: number, maxRetries?: number, fetch?: typeof fetch}} [opts] */
  constructor(secretKey, opts = {}) {
    if (!/^(sk|rk)_test_[A-Za-z0-9_-]{8,}$/.test(secretKey ?? "")) throw new Error("ShyftPay: pass a test secret/restricted key (sk_test_… / rk_test_…)");
    this._key = secretKey; this.baseUrl = (opts.baseUrl ?? "https://shyftpay.vercel.app").replace(/\/+$/, "");
    this.timeoutMs = opts.timeoutMs ?? 20_000; this.maxRetries = opts.maxRetries ?? 2; this._fetch = opts.fetch ?? globalThis.fetch;
    const self = this;
    this.payments = {
      /** @param {{amount:number, currency?:"DZD", description?:string, customer_email?:string, external_ref?:string, category?:string}} p amount in minor units (centimes) */
      create: (p, o) => self._req("POST", "/api/v1/payments", p, { idempotencyKey: o?.idempotencyKey ?? randomUUID() }),
      retrieve: (id) => self._req("GET", `/api/v1/payments/${encodeURIComponent(id)}`),
      list: (q = {}) => self._req("GET", `/api/v1/payments${q.limit ? `?limit=${encodeURIComponent(q.limit)}` : ""}`),
      refund: (id, p = {}, o) => self._req("POST", `/api/v1/payments/${encodeURIComponent(id)}/refunds`, p, { idempotencyKey: o?.idempotencyKey ?? randomUUID() }),
    };
  }

  async _req(method, path, body, { idempotencyKey } = {}) {
    const headers = { authorization: `Bearer ${this._key}`, accept: "application/json", "user-agent": "shyftpay-node/0.1" };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (idempotencyKey) headers["idempotency-key"] = idempotencyKey;
    for (let attempt = 0; ; attempt++) {
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), this.timeoutMs);
      try {
        const res = await this._fetch(this.baseUrl + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ctl.signal });
        const text = await res.text(); let json; try { json = text ? JSON.parse(text) : {}; } catch { json = {}; }
        if (res.ok) return json;
        // Retry only when safe: network/5xx/429 on idempotent requests (GET, or any call carrying an Idempotency-Key).
        if ((res.status === 429 || res.status >= 500) && (method === "GET" || idempotencyKey) && attempt < this.maxRetries) { await sleep(backoff(attempt, res.headers.get("retry-after"))); continue; }
        throw new ShyftPayError(json?.error?.message ?? `HTTP ${res.status}`, { status: res.status, type: json?.error?.type, requestId: res.headers.get("x-request-id") ?? undefined });
      } catch (e) {
        if (e instanceof ShyftPayError) throw e;
        if ((method === "GET" || idempotencyKey) && attempt < this.maxRetries) { await sleep(backoff(attempt)); continue; }
        throw new ShyftPayError(e?.name === "AbortError" ? "Request timed out" : `Network error: ${e?.message ?? e}`, {});
      } finally { clearTimeout(timer); }
    }
  }

  /**
   * Verify a webhook delivery. Pass the RAW request body (string/Buffer), the `ShyftPay-Signature`-style header (`t=…,v1=…[,v1=…]`) and your endpoint secret.
   * Throws on a bad signature or a timestamp older than `toleranceSec` (default 5 min). Returns the parsed event.
   */
  static constructEvent(rawBody, header, secret, toleranceSec = 300, now = Math.floor(Date.now() / 1000)) {
    const body = typeof rawBody === "string" ? rawBody : Buffer.from(rawBody).toString("utf8");
    const parts = String(header ?? "").split(",").map((s) => s.trim().split("="));
    const t = Number(parts.find(([k]) => k === "t")?.[1]), sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v);
    if (!Number.isInteger(t) || !sigs.length) throw new ShyftPayError("Malformed signature header", { type: "signature_verification_error" });
    if (Math.abs(now - t) > toleranceSec) throw new ShyftPayError("Webhook timestamp outside tolerance", { type: "signature_verification_error" });
    const expected = createHmac("sha256", secret).update(`${t}.${body}`).digest();
    const ok = sigs.some((s) => { const b = Buffer.from(s, "hex"); return b.length === expected.length && timingSafeEqual(b, expected); });
    if (!ok) throw new ShyftPayError("Signature mismatch", { type: "signature_verification_error" });
    return JSON.parse(body);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const backoff = (n, retryAfter) => (retryAfter && Number(retryAfter) > 0 ? Math.min(Number(retryAfter), 30) * 1000 : Math.min(250 * 2 ** n, 4000) + Math.random() * 100);
