import { suppressTracing } from "@opentelemetry/core";
import { context, trace, SpanStatusCode, type Attributes, type AttributeValue } from "@opentelemetry/api";
/**
 * Tracing helpers. Without a registered provider (no OTEL endpoint) every call is a cheap no-op.
 * PRIVACY RULES, enforced here: attribute keys that could carry personal/financial data are dropped; values are scrubbed with the logger's redactor;
 * error messages are NEVER recorded (database errors can quote row values) — only the error class; SQL is reduced to operation + table (parameters never leave the process).
 */
const BLOCKED_KEY = /e?mail|pan\b|card|cvc|cvv|pass|secret|token|authorization|cookie|name|phone|iban|rib|address|body|signature|key|fingerprint|last4|payload/i;
const ALLOWED_KEY = new Set(["db.system.name", "db.operation.name", "db.collection.name", "service.name", "error.type"]); // standard semantic-convention keys that contain "name" but carry no personal data
const scrub = (s: string) => s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "***@***").replace(/\b(?:\d[ -]?){13,19}\b/g, "[number]").replace(/(sk_|pk_|whsec_|pm_)[A-Za-z0-9_-]+/g, "$1***").slice(0, 120);
export function safeAttrs(a: Record<string, unknown> = {}): Attributes {
  const out: Attributes = {};
  for (const [k, v] of Object.entries(a)) {
    if (BLOCKED_KEY.test(k) && !ALLOWED_KEY.has(k)) continue;
    if (typeof v === "string") out[k] = scrub(v); else if (typeof v === "number" && Number.isFinite(v)) out[k] = v; else if (typeof v === "boolean") out[k] = v;
  }
  return out;
}
export function sqlInfo(sql: string) {
  const s = sql.trim().replace(/\s+/g, " "), op = (/^\(?\s*(with|select|insert|update|delete|create|alter|drop|begin|commit|rollback|set|lock)\b/i.exec(s)?.[1] ?? "query").toLowerCase();
  const table = /\b(?:from|into|update|join)\s+"?([a-z_][a-z0-9_]*)"?/i.exec(s)?.[1]?.toLowerCase() ?? "";
  return { op, table };
}
const tracer = () => trace.getTracer("shyftpay");
export async function withSpan<T>(name: string, attrs: Record<string, unknown>, fn: () => Promise<T>): Promise<T> {
  return tracer().startActiveSpan(name, { attributes: safeAttrs(attrs) }, async (span) => {
    try { const r = await fn(); span.end(); return r; }
    catch (e) { span.setStatus({ code: SpanStatusCode.ERROR }); span.setAttribute("error.type", e instanceof Error ? e.constructor.name : "unknown"); span.end(); throw e; }
  });
}
export const traced = <A extends unknown[], R>(name: string, fn: (...a: A) => Promise<R>) => (...a: A): Promise<R> => withSpan(name, {}, () => fn(...a));
/** Adds sanitized attributes to the active span (e.g. the final payment status). */
export const annotate = (a: Record<string, unknown>) => { const s = trace.getActiveSpan(); if (!s) return; for (const [k, v] of Object.entries(safeAttrs(a))) s.setAttribute(k, v as AttributeValue); };
export const traceIds = () => { const c = trace.getActiveSpan()?.spanContext(); return c && c.traceId !== "00000000000000000000000000000000" ? { trace_id: c.traceId, span_id: c.spanId } : null; };
/** Polling loops (webhook dispatcher, mail queue, billing) tick every few seconds and would drown real traces in idle spans: they are untraced unless OTEL_TRACE_BACKGROUND=1. Real work they do (HTTP deliveries, payments) is traced when triggered by requests. */
export const tracedLoop = <A extends unknown[], R>(name: string, fn: (...a: A) => Promise<R>) => (...a: A): Promise<R> => process.env.OTEL_TRACE_BACKGROUND === "1" ? withSpan(name, {}, () => fn(...a)) : context.with(suppressTracing(context.active()), () => fn(...a));
/** Wraps a timer callback so everything it does (and every query it runs) is untraced unless OTEL_TRACE_BACKGROUND=1. */
export const bg = <F extends (...a: never[]) => unknown>(fn: F): F => ((...a: Parameters<F>) => process.env.OTEL_TRACE_BACKGROUND === "1" ? fn(...a) : context.with(suppressTracing(context.active()), () => fn(...a))) as F;
