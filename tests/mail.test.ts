import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import { q, num } from "@/lib/db";
import { render, TEMPLATES, layout } from "@/lib/mail-templates";
import { enqueue, processQueue, ingestProviderEvent, mapProviderPayload, checkWebhookAuth, suppress, BACKOFF_MIN, MAX_ATTEMPTS, hasSpf, spfIncludes, dmarcPolicy, EMAIL_RE, getMailProvider } from "@/lib/mail";
import { addContacts, createList, createCampaign, sendCampaign, unsubscribe, unsubscribeToken, renderCampaign, bodyToHtml, campaignStats, sendTest, MAX_CAMPAIGNS_PER_DAY } from "@/lib/marketing";
import { sendVerification, verifyEmail, requestReset, resetPassword } from "@/lib/authmail";
import { notifyOrg, setPref, notifyStaff, runNotificationJobs, emailTo } from "@/lib/notify";
import { createPayment, confirmPayment, refundPayment } from "@/lib/payments";
import { createInvoice, finalizeInvoice, payInvoice, runBilling } from "@/lib/billing";
import { verifyToken } from "@/lib/crypto";

const A = { id: "00000000-0000-0000-0000-0000000000a1", role: "owner" };
let org: string, org2: string, owner: string, fin: string, ownerEmail: string;
const mk = async (name: string) => (await q<{ id: string }>("insert into organizations(name,status) values($1,'verified') returning id", [name]))[0].id;
const user = async (o: string | null, email: string, role: string, kind = "merchant") => (await q<{ id: string }>("insert into users(email,name,password_hash,kind,role,org_id) values($1,$2,'x',$3,$4,$5) returning id", [email, email.split("@")[0], kind, role, o]))[0].id;
const msgs = (to: string) => q<{ id: string; template: string; status: string; subject: string; html: string; body_text: string; headers: Record<string, string> }>("select id,template,status,subject,html,body_text,headers from email_messages where to_email=$1 order by created_at", [to]);
const simple = (to: string, o: Record<string, unknown> = {}) => enqueue({ kind: "transactional", to, template: "t", subject: "Hi", html: "<p>x</p>", text: "x", ...o });

beforeAll(async () => {
  org = await mk("M1"); org2 = await mk("M2"); ownerEmail = "owner1@m1.dz";
  owner = await user(org, ownerEmail, "owner"); fin = await user(org, "fin@m1.dz", "finance_manager");
  await q("insert into protection_policies(category,version,days) values('physical',1,7),('service',1,7) on conflict do nothing");
});
afterEach(() => { vi.unstubAllGlobals(); delete process.env.EMAIL_PROVIDER; delete process.env.BREVO_API_KEY; delete process.env.EMAIL_WEBHOOK_SECRET; });

describe("templates", () => {
  it("renders every template in fr/en/ar with no leftover placeholders", () => {
    for (const t of TEMPLATES) for (const l of ["fr", "en", "ar"] as const) { const r = render(t, l, { name: "N", customer: "C", merchant: "M", number: "INV-1", total: "10", due: "d", status: "s", description: "x", label: "l", business: "b", note: "", docs: "d", category: "c", when: "w", title: "Titre", body: "B", maker: "M", amount: "1", beneficiary: "Bn", card: "Ca", result: "ok" }, "https://x.test/a"); expect(r.html, `${t}/${l}`).not.toContain("{{"); expect(r.subject.length).toBeGreaterThan(2); expect(r.text.length).toBeGreaterThan(5); }
  });
  it("escapes user data, keeps subject single-line, sets RTL for Arabic", () => {
    const r = render("invoice_issued", "fr", { customer: "<script>alert(1)</script>", merchant: 'A"B', number: "1", total: "2", due: "3" }, "https://x.test");
    expect(r.html).not.toContain("<script>"); expect(r.html).toContain("&lt;script&gt;");
    expect(render("staff_alert", "fr", { title: "Bad\r\nBcc: evil@x.com", body: "b" }).subject).not.toMatch(/[\r\n]/);
    const ar = render("verify_email", "ar", { name: "x" }, "https://x.test"); expect(ar.html).toContain('dir="rtl"'); expect(ar.html).toContain('lang="ar"');
    expect(() => render("nope", "fr", {})).toThrow(/inconnu/);
    expect(render("new_login", "fr", { when: "w" }).html.toLowerCase()).not.toContain("unsubscribe");
    expect(layout("en", { title: "t", bodyHtml: "", textBody: "x", url: 'javascript:alert(1)"', ctaLabel: "go" }).html).not.toContain('href="javascript:alert(1)"');
  });
});

describe("queue, suppression, providers", () => {
  it("is idempotent via dedupe key, rejects malformed recipients, records suppressed ones", async () => {
    expect((await simple("a@x.dz", { dedupeKey: "k1" })).status).toBe("queued"); expect((await simple("a@x.dz", { dedupeKey: "k1" })).status).toBe("duplicate");
    expect((await simple("bad@@x")).status).toBe("invalid"); expect((await simple("a@x.dz\r\nBcc:z@z.com")).status).toBe("invalid"); expect(EMAIL_RE.test("john.doe+tag@ex-ample.co.dz")).toBe(true);
    await suppress("sup@x.dz", "all", "hard_bounce"); const r = await simple("SUP@x.dz"); expect(r.status).toBe("suppressed"); expect((await msgs("sup@x.dz"))[0].status).toBe("suppressed");
    await suppress("mk@x.dz", "marketing", "manual"); expect((await simple("mk@x.dz")).status).toBe("queued"); expect((await simple("mk@x.dz", { kind: "marketing" })).status).toBe("suppressed"); // marketing opt-out never blocks transactional
  });
  it("sandbox provider marks sent; without a provider nothing is claimed as sent", async () => {
    await simple("send1@x.dz"); await processQueue(50); expect((await msgs("send1@x.dz"))[0].status).toBe("sent");
    expect(getMailProvider()?.name).toBe("sandbox");
    process.env.EMAIL_PROVIDER = "none"; expect(getMailProvider()).toBeNull(); await simple("nop@x.dz"); const r = await processQueue(50); expect(r.skipped).toBeGreaterThan(0);
    const m = (await q<{ status: string; error: string }>("select status,error from email_messages where to_email='nop@x.dz'"))[0]; expect(m.status).toBe("queued"); expect(m.error).toMatch(/fournisseur/);
  });
  it("brevo adapter: correct request, retry with backoff, then failed; success stores provider id", async () => {
    process.env.EMAIL_PROVIDER = "brevo"; process.env.BREVO_API_KEY = "test-key"; const calls: { url: string; init: RequestInit }[] = []; let ok = false;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => { calls.push({ url, init }); return ok ? new Response(JSON.stringify({ messageId: "<abc@brevo>" }), { status: 201 }) : new Response("err", { status: 500 }); });
    await q("delete from email_messages where to_email in ('br@x.dz','br2@x.dz')"); const a = await simple("br@x.dz", { replyTo: "r@x.dz", toName: "Br" });
    for (let i = 1; i <= MAX_ATTEMPTS; i++) { await q("update email_messages set next_attempt_at=now() where id=$1", [a.id]); await processQueue(5); const m = (await q<{ status: string; attempts: number; next_attempt_at: string }>("select status,attempts,next_attempt_at from email_messages where id=$1", [a.id]))[0]; if (i < MAX_ATTEMPTS) { expect(m.status).toBe("queued"); expect(new Date(m.next_attempt_at).getTime()).toBeGreaterThan(Date.now() + (BACKOFF_MIN[i - 1] - 1) * 60_000); } else expect(m.status).toBe("failed"); }
    const body = JSON.parse(String(calls[0].init.body)); expect(calls[0].url).toBe("https://api.brevo.com/v3/smtp/email"); expect((calls[0].init.headers as Record<string, string>)["api-key"]).toBe("test-key");
    expect(body.to[0]).toEqual({ email: "br@x.dz", name: "Br" }); expect(body.replyTo.email).toBe("r@x.dz"); expect(body.htmlContent).toBeTruthy(); expect(body.sender.email).toContain("@");
    ok = true; const b = await simple("br2@x.dz"); await processQueue(5); expect((await q<{ provider_message_id: string; status: string }>("select provider_message_id,status from email_messages where id=$1", [b.id]))[0]).toEqual({ provider_message_id: "<abc@brevo>", status: "sent" });
    await q("update email_messages set status='queued', attempts=0, next_attempt_at=now() where id=$1", [a.id]); ok = true; await processQueue(5); // retry path of failed message
  });
  it("suppression arriving while a message is queued stops the send", async () => {
    const e = await simple("late@x.dz"); await suppress("late@x.dz", "all", "hard_bounce"); await processQueue(50); expect((await q<{ status: string }>("select status from email_messages where id=$1", [e.id]))[0].status).toBe("suppressed");
  });
});

describe("provider events", () => {
  it("authenticates the webhook and maps provider event names", () => {
    expect(checkWebhookAuth("Bearer s")).toBe(false); process.env.EMAIL_WEBHOOK_SECRET = "s3cret"; expect(checkWebhookAuth("Bearer s3cret")).toBe(true); expect(checkWebhookAuth("s3cret")).toBe(true); expect(checkWebhookAuth("Bearer wrong!")).toBe(false); expect(checkWebhookAuth(null)).toBe(false);
    expect(mapProviderPayload([{ event: "hard_bounce", email: "a@b.co", "message-id": "<m>" }, { event: "spam", email: "c@d.co" }, { event: "weird", email: "e@f.co" }, { event: "click" }]).map((e) => e.type)).toEqual(["hard_bounce", "complaint"]);
  });
  it("hard bounce / complaint suppress globally; duplicates are harmless; opens and clicks recorded", async () => {
    const m = await simple("bounce@x.dz"); await processQueue(50); const pid = (await q<{ p: string }>("select provider_message_id p from email_messages where id=$1", [m.id]))[0].p;
    expect(await ingestProviderEvent({ type: "hard_bounce", email: "Bounce@x.dz", messageId: pid })).toBe("ok"); expect(await ingestProviderEvent({ type: "hard_bounce", email: "bounce@x.dz", messageId: pid })).toBe("ok");
    expect((await q<{ status: string }>("select status from email_messages where id=$1", [m.id]))[0].status).toBe("bounced"); expect((await simple("bounce@x.dz")).status).toBe("suppressed");
    await ingestProviderEvent({ type: "complaint", email: "spam@x.dz" }); expect((await simple("spam@x.dz", { kind: "marketing" })).status).toBe("suppressed");
    const o = await simple("open@x.dz"); await processQueue(50); const op = (await q<{ p: string }>("select provider_message_id p from email_messages where id=$1", [o.id]))[0].p; await ingestProviderEvent({ type: "opened", email: "open@x.dz", messageId: op }); await ingestProviderEvent({ type: "clicked", email: "open@x.dz", messageId: op });
    const r = (await q<{ opened_at: string | null; clicked_at: string | null }>("select opened_at,clicked_at from email_messages where id=$1", [o.id]))[0]; expect(r.opened_at && r.clicked_at).toBeTruthy();
    expect(await ingestProviderEvent({ type: "hard_bounce", email: "not-an-email" })).toBe("ignored");
  });
  it("parses SPF / DMARC records", () => {
    expect(hasSpf([["v=spf1 include:spf.brevo.com ~all"]])).toBe(true); expect(spfIncludes([["v=spf1 include:spf.brevo.com ~all"]], "spf.brevo.com")).toBe(true); expect(spfIncludes([["v=spf1 -all"]], "spf.brevo.com")).toBe(false);
    expect(hasSpf([["google-site-verification=x"]])).toBe(false); expect(dmarcPolicy([["v=DMARC1; p=Quarantine; rua=mailto:a@b.c"]])).toBe("quarantine"); expect(dmarcPolicy([["nothing"]])).toBeNull();
  });
});

describe("marketing", () => {
  const attest = true;
  it("requires consent attestation; records consent; imports are validated and deduped", async () => {
    await expect(addContacts(org, A, "a@b.co", false)).rejects.toThrow(/consentement/);
    const lst = await createList(org, "Clients"); await expect(createList(org, "Clients")).rejects.toThrow(/existe/);
    const r = await addContacts(org, A, "c1@x.dz, Amine B\nc2@x.dz;Lina\nnot-an-email\nc1@x.dz\nc3@x.dz", attest, lst); expect(r).toEqual({ added: 3, skipped: 1 });
    expect(num((await q<{ n: string }>("select count(*) n from consent_records where org_id=$1 and action='granted'", [org]))[0].n)).toBe(3);
    await expect(q("delete from consent_records")).rejects.toThrow(); await expect(addContacts(org, A, Array(501).fill("x@y.co").join("\n"), attest)).rejects.toThrow(/Maximum/);
    await addContacts(org2, A, "c1@x.dz\nother@x.dz", attest); // same person at another merchant: independent relationship
  });
  it("renders safe HTML from plain text with footer address and unsubscribe link", () => {
    const h = bodyToHtml("Salut {{name}}\n\n<img src=x onerror=alert(1)> visitez https://exemple.dz/promo", { name: "<b>Z</b>", email: "e" }); expect(h).not.toContain("<img"); expect(h).not.toContain("<b>"); expect(h).toContain('<a href="https://exemple.dz/promo"');
    const r = renderCampaign({ subject: "S", body: "Hello", postal_address: "1 rue Didouche, Alger", org: "M1" }, { email: "a@b.co", name: null }, "https://app/unsubscribe/tok"); expect(r.html).toContain("1 rue Didouche"); expect(r.html).toContain("unsubscribe/tok"); expect(r.text).toContain("tok");
  });
  it("sends only to subscribed contacts of the same merchant, once, with unsubscribe headers", async () => {
    const lst = (await q<{ id: string }>("select id from contact_lists where org_id=$1", [org]))[0].id;
    await expect(createCampaign(org, A, { name: "n", subject: "Promo", body: "short", postalAddress: "x", listId: lst })).rejects.toThrow();
    const id = await createCampaign(org, A, { name: "Soldes", subject: "Soldes de saison", body: "Bonjour {{name}}, profitez de -20% !\nhttps://m1.dz", postalAddress: "1 rue Didouche, Alger", listId: lst });
    await unsubscribe(unsubscribeToken(org, "c2@x.dz")); // c2 opts out before sending
    const r = await sendCampaign(org, A, id); expect(r.recipients).toBe(2); expect(r.queued).toBe(2);
    expect((await msgs("c1@x.dz")).filter((m) => m.template === "campaign")).toHaveLength(1); expect((await msgs("c2@x.dz")).some((m) => m.template === "campaign")).toBe(false); expect((await msgs("other@x.dz")).some((m) => m.template === "campaign")).toBe(false);
    const m = (await msgs("c1@x.dz")).find((x) => x.template === "campaign")!; expect(m.headers["List-Unsubscribe"]).toMatch(/^<http.*\/unsubscribe\/.+>$/); expect(m.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    await expect(sendCampaign(org, A, id)).rejects.toThrow(/déjà/); await expect(sendCampaign(org2, A, id)).rejects.toThrow(/introuvable/);
    await processQueue(50); expect(num((await campaignStats(id)).sent)).toBe(2);
  });
  it("unsubscribe is idempotent, signed, per-merchant; opt-out between queue and send is honoured", async () => {
    const tok = unsubscribeToken(org, "c1@x.dz"); expect(verifyToken("unsub", tok)).toBe(`${org}|c1@x.dz`);
    const bad = tok.slice(0, -2) + "xx"; await expect(unsubscribe(bad)).rejects.toThrow(/invalide/); await expect(unsubscribe("garbage")).rejects.toThrow();
    expect((await unsubscribe(tok)).changed).toBe(true); expect((await unsubscribe(tok)).changed).toBe(false);
    expect((await q<{ status: string }>("select status from contacts where org_id=$1 and email='c1@x.dz'", [org]))[0].status).toBe("unsubscribed"); expect((await q<{ status: string }>("select status from contacts where org_id=$2 and email=$1", ["c1@x.dz", org2]))[0].status).toBe("subscribed");
    expect(num((await q<{ n: string }>("select count(*) n from consent_records where org_id=$1 and email='c1@x.dz' and action='withdrawn'", [org]))[0].n)).toBe(1);
    await addContacts(org, A, "late@m1.dz", true); const lst2 = await createList(org, "Late"); await addContacts(org, A, "late@m1.dz", true, lst2);
    const id = await createCampaign(org, A, { name: "Late", subject: "Late one", body: "Contenu de la campagne", postalAddress: "1 rue Didouche, Alger", listId: lst2 }); await sendCampaign(org, A, id);
    await unsubscribe(unsubscribeToken(org, "late@m1.dz")); await processQueue(50); expect((await msgs("late@m1.dz")).find((m) => m.template === "campaign")!.status).toBe("suppressed");
    expect((await sendTest(org, A, id, "me@m1.dz")).status).toBe("queued");
  });
  it("limits campaigns per day", async () => {
    const o = await mk("M3"); await addContacts(o, A, "z@x.dz", true);
    for (let i = 0; i < MAX_CAMPAIGNS_PER_DAY; i++) { const id = await createCampaign(o, A, { name: `c${i}`, subject: "Sujet ok", body: "Contenu de la campagne", postalAddress: "1 rue Didouche, Alger" }); await sendCampaign(o, A, id); }
    const id = await createCampaign(o, A, { name: "extra", subject: "Sujet ok", body: "Contenu de la campagne", postalAddress: "1 rue Didouche, Alger" }); await expect(sendCampaign(o, A, id)).rejects.toThrow(/Limite/);
  });
});

describe("account emails", () => {
  it("verification: hashed single-use token, link in email, idempotent", async () => {
    const u = await user(null, "verify@x.dz", "customer", "customer"); expect(await sendVerification(u)).toBe(true);
    const m = (await msgs("verify@x.dz"))[0]; const tok = /\/verify\/([0-9a-f]{64})/.exec(m.html)![1];
    expect(JSON.stringify(await q("select token_hash from auth_tokens"))).not.toContain(tok);
    await verifyEmail(tok); expect((await q<{ v: string | null }>("select email_verified_at v from users where id=$1", [u]))[0].v).toBeTruthy(); await expect(verifyEmail(tok)).rejects.toThrow(/invalide/);
    expect(await sendVerification(u)).toBe(false); // already verified
    const u2 = await user(null, "verify2@x.dz", "customer", "customer"); await sendVerification(u2); const t2 = /\/verify\/([0-9a-f]{64})/.exec((await msgs("verify2@x.dz"))[0].html)![1];
    await q("update auth_tokens set expires_at=now()-interval '1 minute' where user_id=$1", [u2]); await expect(verifyEmail(t2)).rejects.toThrow(/expiré/);
  });
  it("password reset: no enumeration, single use, expiry, revokes sessions, notifies, rate limited", async () => {
    const u = await user(null, "reset@x.dz", "customer", "customer"); await q("insert into sessions(id,user_id,expires_at) values('s1',$1,now()+interval '1 day'),('s2',$1,now()+interval '1 day')", [u]);
    await requestReset("ghost@nowhere.dz"); expect((await msgs("ghost@nowhere.dz"))).toHaveLength(0);
    await requestReset("Reset@X.dz"); const tok = /\/reset\/([0-9a-f]{64})/.exec((await msgs("reset@x.dz"))[0].html)![1];
    await expect(resetPassword(tok, "short")).rejects.toThrow(/10/); const old = (await q<{ h: string }>("select password_hash h from users where id=$1", [u]))[0].h;
    await resetPassword(tok, "A-brand-new-passphrase"); expect((await q<{ h: string }>("select password_hash h from users where id=$1", [u]))[0].h).not.toBe(old); expect((await q("select 1 from sessions where user_id=$1", [u])).length).toBe(0);
    await expect(resetPassword(tok, "Another-passphrase-123")).rejects.toThrow(/invalide/); expect((await msgs("reset@x.dz")).some((m) => m.template === "password_changed")).toBe(true);
    await requestReset("reset@x.dz"); await requestReset("reset@x.dz"); await requestReset("reset@x.dz"); expect((await msgs("reset@x.dz")).filter((m) => m.template === "reset_password").length).toBe(3); // 4th within the hour is dropped
    const t2 = /\/reset\/([0-9a-f]{64})/.exec((await msgs("reset@x.dz")).filter((m) => m.template === "reset_password").pop()!.html)![1]; await q("update auth_tokens set expires_at=now()-interval '1 second' where token_hash is not null and user_id=$1", [u]); await expect(resetPassword(t2, "Yet-another-passphrase1")).rejects.toThrow(/expiré/);
  });
});

describe("notifications & hooks", () => {
  it("fans out by role, honours preferences, security cannot be disabled, deduplicates", async () => {
    await notifyOrg(org, { category: "billing", template: "staff_alert", data: { title: "Facture", body: "b" }, dedupeKey: "d1", inApp: { title: "Facture payée" } });
    expect((await msgs("fin@m1.dz")).some((m) => m.template === "staff_alert")).toBe(true); expect(num((await q<{ n: string }>("select count(*) n from notifications where user_id=$1", [fin]))[0].n)).toBe(1);
    await notifyOrg(org, { category: "billing", template: "staff_alert", data: { title: "Facture", body: "b" }, dedupeKey: "d1" }); expect((await msgs("fin@m1.dz")).filter((m) => m.template === "staff_alert")).toHaveLength(1);
    await setPref(fin, "billing", false); await notifyOrg(org, { category: "billing", template: "staff_alert", data: { title: "2", body: "b" }, dedupeKey: "d2", inApp: { title: "bis" } });
    expect((await msgs("fin@m1.dz")).filter((m) => m.template === "staff_alert")).toHaveLength(1); expect(num((await q<{ n: string }>("select count(*) n from notifications where user_id=$1", [fin]))[0].n)).toBe(2); // in-app stays
    await expect(setPref(fin, "security", false)).rejects.toThrow(/sécurité/); await expect(setPref(fin, "nope", false)).rejects.toThrow(/inconnue/);
    await notifyOrg(org, { category: "account", template: "staff_alert", data: { title: "Compte", body: "b" }, dedupeKey: "d3" }); expect((await msgs("fin@m1.dz")).some((m) => m.subject === "Compte")).toBe(false); expect((await msgs(ownerEmail)).some((m) => m.subject === "Compte")).toBe(true);
  });
  it("never breaks the caller on bad input", async () => { expect(await emailTo({ to: "garbage", template: "staff_alert", data: { title: "t", body: "b" } })).toEqual({ status: "invalid" }); expect(await emailTo({ to: "x@y.dz", template: "does_not_exist", data: {} })).toBeUndefined(); });
  it("business flows enqueue customer and merchant emails exactly once", async () => {
    const cust = "buyer@c.dz"; const pid = await createPayment(org, { amount: 120000, email: cust, description: "Casque" }); await confirmPayment(pid, "0000000000000001");
    const rc = (await msgs(cust)).filter((m) => m.template === "payment_receipt"); expect(rc).toHaveLength(1); expect(rc[0].html).toContain("/track/"); expect(rc[0].subject).toContain("M1");
    await refundPayment({ id: owner, role: "owner", org_id: org }, pid, 20000, "t", "r-mail"); await refundPayment({ id: owner, role: "owner", org_id: org }, pid, 20000, "t", "r-mail"); expect((await msgs(cust)).filter((m) => m.template === "refund_confirmation")).toHaveLength(1);
    const inv = (await createInvoice(org, A, { customerName: "Karim", customerEmail: "karim@c.dz", lines: [{ description: "Conseil", quantity: 1, unit_amount_minor: 500000 }], dueDays: 5 }))!; await finalizeInvoice(org, A, inv);
    const issued = (await msgs("karim@c.dz")).filter((m) => m.template === "invoice_issued"); expect(issued).toHaveLength(1); expect(issued[0].html).toMatch(/\/i\/[0-9a-f]{64}/);
    const due = new Date((await q<{ d: string }>("select due_date d from invoices where id=$1", [inv]))[0].d); await runBilling(new Date(due.getTime() - 2 * 864e5)); await runBilling(new Date(due.getTime() - 2 * 864e5));
    expect((await msgs("karim@c.dz")).filter((m) => m.template === "invoice_reminder")).toHaveLength(1);
    const tok = (await q<{ t: string }>("select token t from invoices where id=$1", [inv]))[0].t; await confirmPayment(await payInvoice(tok), "0000000000000001");
    expect((await msgs("karim@c.dz")).filter((m) => m.template === "invoice_paid")).toHaveLength(1); expect((await msgs(ownerEmail)).filter((m) => m.subject.includes("INV-")).length).toBeGreaterThan(0);
  });
  it("jobs: KYB expiry notices once per band, stale review cases alert staff once", async () => {
    const o = await mk("M4"); await user(o, "own4@m4.dz", "owner"); const c = (await q<{ id: string }>("insert into kyb_cases(org_id,form_key,form_version,status) values($1,'kyb_default',1,'verified') returning id", [o]))[0].id;
    await q("insert into kyb_documents(case_id,field_key,version,original_name,mime,size,sha256,storage_key,dek_enc,expires_on) values($1,'doc_id_card',1,'a.pdf','application/pdf',1,'h','k','d', current_date + 5)", [c]);
    const r1 = await runNotificationJobs(); await runNotificationJobs(); expect(r1.expiry).toBeGreaterThan(0); expect((await msgs("own4@m4.dz")).filter((m) => m.template === "kyb_expiring")).toHaveLength(1);
    await user(null, "risk@staff.dz", "risk_analyst", "staff"); const rc = (await q<{ id: string }>("insert into risk_cases(org_id,category,subject_type,subject_id,created_at) values($1,'fraud','payment','p-stale', now()-interval '3 days') returning id", [org]))[0].id; void rc;
    await runNotificationJobs(); await runNotificationJobs(); expect((await msgs("risk@staff.dz")).filter((m) => m.template === "staff_alert")).toHaveLength(1);
    await notifyStaff("kyb:review", { category: "compliance", template: "staff_alert", data: { title: "x", body: "y" } });
  });
});
