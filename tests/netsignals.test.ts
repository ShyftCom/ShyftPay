import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { q, num } from "@/lib/db";
import { parseIp, netContext } from "@/lib/netsignals";
import { ensureDefaultRules, purgeCheckoutAttempts } from "@/lib/risk";
import { confirmPayment, createPayment, completeAuth } from "@/lib/payments";

const hd = (ip: string, extra: Record<string, string> = {}) => new Headers({ "x-forwarded-for": ip, "user-agent": "UA/1", "accept-language": "fr", ...extra });
let org: string;
const mk = (email: string) => createPayment(org, { amount: 5000, email });
const signals = async (id: string) => (await q<{ signals: { rule: string; detail: string }[] }>("select signals from risk_events where subject_id=$1", [id])).flatMap((e) => e.signals);

beforeAll(async () => {
  process.env.VERCEL = "1";
  await ensureDefaultRules();
  await q("insert into feature_flags(key,enabled,locked) values('sandbox_provider',true,false) on conflict do nothing");
  await q("insert into protection_policies(category,version,days) values('physical',1,7) on conflict do nothing");
  org = (await q<{ id: string }>("insert into organizations(name,status,created_at) values('Net','verified', now() - interval '400 days') returning id"))[0].id;
});
afterAll(() => { delete process.env.VERCEL; });

describe("network signals", () => {
  it("normalises addresses and prefixes; stores hashes only", () => {
    expect(parseIp("203.0.113.7")).toEqual({ ip: "203.0.113.7", net: "203.0.113" });
    expect(parseIp("::ffff:203.0.113.7")?.ip).toBe("203.0.113.7");
    expect(parseIp("2001:db8::1")).toEqual(parseIp("2001:0DB8:0:0:0:0:0:0001"));
    expect(parseIp("2001:db8:1:2::9")?.net).toBe("2001:db8:1");
    expect(parseIp("local")).toBeNull();
    const a = netContext(hd("203.0.113.7")), b = netContext(hd("203.0.113.8"));
    expect(a.ipHash).not.toBe(b.ipHash); expect(a.netHash).toBe(b.netHash); expect(a.deviceHash).toBe(b.deviceHash);
    expect(JSON.stringify(a)).not.toContain("203.0.113");
    expect(netContext(hd("1.20.3.4")).ipHash).not.toBe(netContext(hd("12.0.3.4")).ipHash);
    expect(netContext(hd("local")).ipHash).toBeNull();
  });
  it("flags card testing from one address, without the address in the explanation", async () => {
    const net = netContext(hd("198.51.100.20"));
    const cards = ["0000000000000002", "0000000000000001", "0000000000000003", "4242424242424242", "5555555555554444"];
    let last = "";
    for (const [i, c] of cards.entries()) { last = await mk(`t${i}@y.co`); await confirmPayment(last, c, { net }); }
    const s = await signals(last);
    expect(s.map((x) => x.rule)).toEqual(expect.arrayContaining(["cards_ip", "cards_device"]));
    expect(JSON.stringify(s)).not.toContain("198.51");
  });
  it("records outcomes, follows 3DS, flags a country mismatch and purges old rows", async () => {
    const id = await mk("c@y.co"); const net = netContext(hd("192.0.2.5", { "x-vercel-ip-country": "FR" }));
    await confirmPayment(id, { pan: "4000 0025 0000 3155", expMonth: 12, expYear: 2031, cvc: "123", scheme: "visa", name: "A B", email: "c@y.co", country: "DZ" }, { net });
    const outcome = async () => (await q<{ outcome: string }>("select outcome from checkout_attempts where payment_id=$1", [id]))[0].outcome;
    expect(await outcome()).toBe("requires_authentication");
    expect((await signals(id)).map((x) => x.rule)).toContain("ip_country_mismatch");
    await completeAuth(id, false); expect(await outcome()).toBe("failed");
    await q("update checkout_attempts set created_at = now() - interval '91 days' where payment_id=$1", [id]);
    await purgeCheckoutAttempts();
    expect(num((await q<{ n: string }>("select count(*) n from checkout_attempts where payment_id=$1", [id]))[0].n)).toBe(0);
  });
});
