import type { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
/** Starts OpenTelemetry tracing when OTEL_EXPORTER_OTLP_ENDPOINT (or ..._TRACES_ENDPOINT) is set; otherwise tracing stays a no-op. Standard OTEL_* variables (headers, timeouts, service name) are honoured by the SDK. */
export const otelEnabled = (env = process.env) => !!(env.OTEL_EXPORTER_OTLP_ENDPOINT || env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT);
export const samplingRatio = (env = process.env) => { const r = env.OTEL_TRACES_SAMPLER_ARG === undefined ? (env.NODE_ENV === "production" ? 0.1 : 1) : Number(env.OTEL_TRACES_SAMPLER_ARG); return Number.isFinite(r) ? Math.min(1, Math.max(0, r)) : 0.1; };
const g = globalThis as unknown as { __otel?: NodeTracerProvider };
export async function initTelemetry(): Promise<NodeTracerProvider | null> {
  if (g.__otel) return g.__otel; if (!otelEnabled()) return null;
  const [{ NodeTracerProvider }, { BatchSpanProcessor, ParentBasedSampler, TraceIdRatioBasedSampler }, { OTLPTraceExporter }, { resourceFromAttributes }] = await Promise.all([import("@opentelemetry/sdk-trace-node"), import("@opentelemetry/sdk-trace-base"), import("@opentelemetry/exporter-trace-otlp-http"), import("@opentelemetry/resources")]);
  const provider = new NodeTracerProvider({
    resource: resourceFromAttributes({ "service.name": process.env.OTEL_SERVICE_NAME ?? "shyftpay", "service.version": process.env.APP_VERSION ?? "dev", "deployment.environment.name": process.env.NODE_ENV ?? "development" }),
    sampler: new ParentBasedSampler({ root: new TraceIdRatioBasedSampler(samplingRatio()) }),
    spanProcessors: [new BatchSpanProcessor(new OTLPTraceExporter(), { maxQueueSize: 2048, maxExportBatchSize: 256, scheduledDelayMillis: 5000, exportTimeoutMillis: 10_000 })],
  });
  provider.register(); g.__otel = provider; return provider;
}
/** Flushes pending spans (called from the SIGTERM drain). */
export async function shutdownTelemetry() { const p = g.__otel; g.__otel = undefined; if (p) await Promise.race([p.shutdown(), new Promise((r) => setTimeout(r, 3000))]).catch(() => undefined); }
