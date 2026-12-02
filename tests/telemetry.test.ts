import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import { InMemorySpanExporter, SimpleSpanProcessor } from "@opentelemetry/sdk-trace-base";
import { q } from "@/lib/db";
import { createPayment, confirmPayment } from "@/lib/payments";
import { safeAttrs, sqlInfo, withSpan, traceIds, tracedLoop } from "@/lib/telemetry";
import { log } from "@/lib/log";
import { otelEnabled, samplingRatio, initTelemetry } from "@/lib/otel-init";
import { checkEnv } from "@/lib/env";

const exporter = new InMemorySpanExporter();
const provider = new NodeTracerProvider({ spanProcessors: [new SimpleSpanProcessor(exporter)] });
beforeAll(() => { provider.register(); });
beforeEach(() => exporter.reset());
const dump = () => exporter.getFinishedSpans();

describe("sanitising", () => {
  it("drops personal/financial attribute keys, scrubs values, ignores objects", () => {
    const a = safeAttrs({ email: "a@b.dz", "card.last4": "4242", cardholder_name: "X", password: "p", token: "t", api_key: "k", fingerprint: "f", "payment.id": "p-1", note: "mail me at john@doe.dz or 4242 4242 4242 4242 sk_test_abc123", n: 5, ok: true, obj: { a: 1 }, nan: NaN });
    expect(Object.keys(a).sort()).toEqual(["n", "note", "ok", "payment.id"]); expect(String(a.note)).not.toMatch(/john|4242|abc123/);
  });
  it("reduces SQL to operation + table (no parameters or values)", () => {
    expect(sqlInfo("select * from payments where id=$1")).toEqual({ op: "select", table: "payments" }); expect(sqlInfo("  INSERT INTO audit_logs(a) values($1)")).toEqual({ op: "insert", table: "audit_logs" });
    expect(sqlInfo("update users set x=1 where email='a@b.dz'")).toEqual({ op: "update", table: "users" }); expect(sqlInfo("with x as (select 1) select * from refunds").op).toBe("with"); expect(sqlInfo("begin").op).toBe("begin");
  });
});

describe("spans", () => {
  it("payment flow emits db + business spans and never any card, email or name data", async () => {
    const org = (await q<{ id: string }>("insert into organizations(name,status) values('Trace Shop','verified') returning id"))[0].id; exporter.reset();
    const id = await createPayment(org, { amount: 150000, description: "Casque confidentiel", email: "buyer@trace.dz" });
    await confirmPayment(id, { pan: "4242 4242 4242 4242", expMonth: 12, expYear: 2034, cvc: "737", scheme: "visa", name: "Amine Benali", email: "buyer@trace.dz" });
    const names = dump().map((s) => s.name); expect(names).toContain("payment.settle"); expect(names).toContain("db.transaction"); expect(names.some((n) => /^db\.insert/.test(n))).toBe(true);
    const settle = dump().find((s) => s.name === "payment.settle")!; expect(settle.attributes["payment.status"]).toBe("succeeded"); expect(settle.attributes["payment.brand"]).toBe("visa");
    const all = JSON.stringify(dump().map((s) => ({ n: s.name, a: s.attributes, e: s.events, l: s.links }))).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<uuid>"); // random ids may contain digit runs like "737" by chance
    for (const bad of ["4242", "737", "Amine", "Benali", "buyer@trace.dz", "Casque", "SELECT", "insert into", "$1"]) expect(all, bad).not.toContain(bad);
    const dbSpan = dump().find((s) => s.name.startsWith("db.insert payments"))!; expect(dbSpan.attributes["db.system.name"]).toBe("postgresql"); expect(dbSpan.attributes["db.collection.name"]).toBe("payments");
    const inner = dump().find((x) => x.name === "db.update payments")!; expect(inner.parentSpanContext?.spanId).toBeTruthy(); // nested under the transaction/settle spans
  });
  it("failed operations are marked ERROR with only the error class: no message (it may quote row data), no exception event", async () => {
    await q("insert into users(email,name,password_hash,kind,role) values('dup@trace.dz','D','x','customer','customer')");
    exporter.reset(); await expect(q("insert into users(email,name,password_hash,kind,role) values('dup@trace.dz','D','x','customer','customer')")).rejects.toThrow();
    const s = dump().find((x) => x.name === "db.insert users")!; expect(s.status.code).toBe(2); expect(s.attributes["error.type"]).toBeTruthy(); expect(s.events.length).toBe(0);
    expect(JSON.stringify([s.attributes, s.status, s.events])).not.toContain("dup@trace.dz");
  });
  it("logs carry trace_id/span_id inside a span and none outside", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    log("info", "outside"); await withSpan("test.span", {}, async () => { log("info", "inside"); expect(traceIds()?.trace_id).toMatch(/^[0-9a-f]{32}$/); });
    const lines = spy.mock.calls.map((c) => JSON.parse(String(c[0]))); spy.mockRestore();
    expect(lines.find((l) => l.msg === "outside").trace_id).toBeUndefined(); expect(lines.find((l) => l.msg === "inside").trace_id).toMatch(/^[0-9a-f]{32}$/);
  });
});

describe("background loops", () => {
  it("idle polling loops are untraced by default (including their DB queries) and traced when OTEL_TRACE_BACKGROUND=1", async () => {
    const tick = tracedLoop("job.test_tick", async () => { await q("select 1 as x"); return 1; });
    delete process.env.OTEL_TRACE_BACKGROUND; exporter.reset(); await tick(); expect(dump().length).toBe(0);
    process.env.OTEL_TRACE_BACKGROUND = "1"; exporter.reset(); await tick(); expect(dump().map((x) => x.name)).toContain("job.test_tick"); delete process.env.OTEL_TRACE_BACKGROUND;
  });
});

describe("configuration", () => {
  it("tracing is off without an endpoint and sampling is clamped (10% default in production)", async () => {
    expect(otelEnabled({} as never)).toBe(false); expect(otelEnabled({ OTEL_EXPORTER_OTLP_ENDPOINT: "https://x" } as never)).toBe(true); expect(otelEnabled({ OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "https://x/v1/traces" } as never)).toBe(true);
    expect(samplingRatio({ NODE_ENV: "production" } as never)).toBe(0.1); expect(samplingRatio({ NODE_ENV: "development" } as never)).toBe(1); expect(samplingRatio({ OTEL_TRACES_SAMPLER_ARG: "7" } as never)).toBe(1); expect(samplingRatio({ OTEL_TRACES_SAMPLER_ARG: "-1" } as never)).toBe(0); expect(samplingRatio({ OTEL_TRACES_SAMPLER_ARG: "abc" } as never)).toBe(0.1);
    expect(await initTelemetry()).toBeNull();
  });
  it("production env check validates the OTLP endpoint and sampler argument", () => {
    const base = { NODE_ENV: "production", DATABASE_URL: "postgres://x@db/x?sslmode=require", APP_ENC_KEY: Buffer.alloc(32, 1).toString("base64"), APP_ORIGIN: "https://p.example.dz" };
    expect(checkEnv({ ...base, OTEL_EXPORTER_OTLP_ENDPOINT: "https://otel.example.com" }).ok).toBe(true); expect(checkEnv({ ...base, OTEL_EXPORTER_OTLP_ENDPOINT: "not a url" }).ok).toBe(false); expect(checkEnv({ ...base, OTEL_EXPORTER_OTLP_ENDPOINT: "ftp://x" }).ok).toBe(false);
    expect(checkEnv({ ...base, OTEL_EXPORTER_OTLP_ENDPOINT: "http://collector:4318" }).warnings.join()).not.toMatch(/OTLP/); expect(checkEnv({ ...base, OTEL_EXPORTER_OTLP_ENDPOINT: "http://otel.example.com" }).warnings.join()).toMatch(/OTLP/);
    expect(checkEnv({ ...base, OTEL_TRACES_SAMPLER_ARG: "2" }).ok).toBe(false); expect(checkEnv({ ...base, OTEL_TRACES_SAMPLER_ARG: "0.25" }).ok).toBe(true);
  });
});
