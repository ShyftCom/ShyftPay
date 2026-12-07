# shyftpay-node (sandbox)

Zero-dependency server client for the ShyftPay API (Node 18+).

```js
import ShyftPay from "./shyftpay.mjs";
const sp = new ShyftPay(process.env.SHYFTPAY_SECRET_KEY, { baseUrl: "https://YOUR-HOST" });
const p = await sp.payments.create({ amount: 250000, description: "Order #1042" }); // centimes DZD
await sp.payments.retrieve(p.id);
await sp.payments.refund(p.id, { amount: 50000, reason: "partial return" });

// Webhooks: pass the RAW body
const event = ShyftPay.constructEvent(rawBody, req.headers["shyftpay-signature"], process.env.WEBHOOK_SECRET);
```

Test keys only (`sk_test_…` / `rk_test_…`): live keys are locked. Idempotency keys are generated for you; GETs and idempotent calls are retried on network errors, 429 and 5xx. Browser side: see `/developers/sdk` and `/sdk/shyftpay.js`.
