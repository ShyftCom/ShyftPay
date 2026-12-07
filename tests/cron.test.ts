import { describe, it, expect, afterAll } from "vitest";
import { GET } from "@/app/api/cron/tick/route";

const call = (auth?: string) => GET(new Request("http://x/api/cron/tick", { headers: auth ? { authorization: auth } : {} }));
afterAll(() => { delete process.env.CRON_SECRET; });

describe("cron tick", () => {
  it("is disabled without a strong secret and refuses wrong ones", async () => {
    delete process.env.CRON_SECRET; expect((await call("Bearer ")).status).toBe(404);
    process.env.CRON_SECRET = "short"; expect((await call("Bearer short")).status).toBe(404);
    process.env.CRON_SECRET = "test-cron-secret-0123456789";
    expect((await call()).status).toBe(404); expect((await call("Bearer nope")).status).toBe(404);
  });
  it("runs due jobs with the right secret", async () => {
    process.env.CRON_SECRET = "test-cron-secret-0123456789";
    const r = await call("Bearer test-cron-secret-0123456789"); expect(r.status).toBe(200); expect((await r.json()).ok).toBe(true);
  });
});
