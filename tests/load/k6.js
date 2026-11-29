// k6 load test (https://k6.io) — NOT executed in the authoring environment. Run against a staging stack:
//   K6_BASE=https://staging.example.dz K6_API_KEY=sk_test_... k6 run tests/load/k6.js
import http from "k6/http"; import { check, sleep } from "k6"; import { Trend } from "k6/metrics";
const create = new Trend("payment_create_ms");
export const options = {
  scenarios: {
    health: { executor: "constant-arrival-rate", rate: 50, timeUnit: "1s", duration: "1m", preAllocatedVUs: 20, exec: "health" },
    api: { executor: "ramping-vus", startVUs: 1, stages: [{ duration: "30s", target: 20 }, { duration: "1m", target: 20 }, { duration: "15s", target: 0 }], exec: "api" },
  },
  thresholds: { http_req_failed: ["rate<0.01"], "http_req_duration{scenario:health}": ["p(95)<150"], payment_create_ms: ["p(95)<600"], checks: ["rate>0.99"] },
};
const base = __ENV.K6_BASE || "http://localhost:3000";
export function health() { check(http.get(`${base}/api/ready`), { ready: (r) => r.status === 200 }); }
export function api() {
  const h = { headers: { Authorization: `Bearer ${__ENV.K6_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": `k6-${__VU}-${__ITER}` } };
  const r = http.post(`${base}/api/v1/payments`, JSON.stringify({ amount: 100000 + (__ITER % 50) * 100, description: "load test" }), h); create.add(r.timings.duration);
  check(r, { created: (x) => x.status === 201 }); const id = r.json("id"); if (id) check(http.get(`${base}/api/v1/payments/${id}`, h), { fetched: (x) => x.status === 200 });
  sleep(0.2);
}
