export const dynamic = "force-static";
const err = { description: "Erreur", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } };
const idem = { name: "Idempotency-Key", in: "header", schema: { type: "string", maxLength: 64 } };
export function GET() {
  return Response.json({
    openapi: "3.0.3", info: { title: "ShyftPay API (sandbox)", version: "1.0.0", description: "Montants en unités mineures (centimes DZD). Sandbox uniquement : aucune opération réelle." },
    servers: [{ url: "/api/v1" }], security: [{ bearer: [] }],
    components: {
      securitySchemes: { bearer: { type: "http", scheme: "bearer", description: "sk_test_…" } },
      schemas: {
        Error: { type: "object", properties: { error: { type: "object", properties: { type: { type: "string" }, message: { type: "string" } } } } },
        Payment: { type: "object", properties: { id: { type: "string", format: "uuid" }, object: { type: "string" }, amount: { type: "integer" }, currency: { type: "string", enum: ["DZD"] }, status: { type: "string" }, description: { type: "string", nullable: true }, customer_email: { type: "string", nullable: true }, amount_refunded: { type: "integer" }, fee: { type: "integer" }, created: { type: "string", format: "date-time" }, livemode: { type: "boolean" }, checkout_url: { type: "string" } } },
      },
    },
    paths: {
      "/payments": {
        post: { summary: "Créer un paiement (scope payments:write)", parameters: [idem], requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["amount"], properties: { amount: { type: "integer", minimum: 100 }, currency: { type: "string", enum: ["DZD"] }, description: { type: "string" }, customer_email: { type: "string" }, category: { type: "string", enum: ["physical", "electronics", "digital", "service"] } } } } } }, responses: { "201": { description: "Créé" }, "200": { description: "Rejeu idempotent" }, "400": err, "401": err, "409": err } },
        get: { summary: "Lister les paiements (scope payments:read)", parameters: [{ name: "limit", in: "query", schema: { type: "integer", maximum: 100 } }], responses: { "200": { description: "Liste" } } },
      },
      "/payments/{id}": { get: { summary: "Récupérer un paiement (scope payments:read)", parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "OK" }, "404": err } } },
      "/payments/{id}/refunds": { post: { summary: "Rembourser (scope refunds:write, Idempotency-Key requis)", parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }, { ...idem, required: true }], requestBody: { content: { "application/json": { schema: { type: "object", properties: { amount: { type: "integer" }, reason: { type: "string" } } } } } }, responses: { "201": { description: "Remboursé" }, "422": err } } },
    },
    "x-webhooks": { signature: "ShyftPay-Signature: t=<unix>,v1=<hex HMAC-SHA256(secret, `${t}.${rawBody}`)> ; rejeter si |now-t|>300s ; dédupliquer par event id", events: ["payment.succeeded", "payment.failed", "payment.requires_authentication", "refund.created", "order.delivered", "dispute.opened", "dispute.resolved", "settlement.confirmed", "ping"] },
  });
}
