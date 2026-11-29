import { describe, it, expect, beforeAll } from "vitest";
import { q, num } from "@/lib/db";
import { createTicket, addMessage, loadTicket, loadByToken, canView, messagesFor, attachmentsFor, readAttachment, slaState, slaPolicies, setSla, takeTicket, assignTicket, setStatus, setPriority, escalate, rate, closeByRequester, saveCanned, toggleCanned, inbox, supportStats, listForMerchant, runSupportJobs, CATEGORIES, DEFAULT_SLA, MAX_FILES, ticketUrl, type Viewer, type Ticket } from "@/lib/support";
import { runBilling } from "@/lib/billing";

const PDF = Buffer.from("%PDF-1.4\n%%EOF"); const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)]);
const EICAR = Buffer.concat([PNG, Buffer.from("X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*")]);
let org: string, org2: string, owner: string, member: string, other: string, agent: string, mgr: string, compl: string;
const user = async (o: string | null, email: string, role: string, kind: string) => (await q<{ id: string }>("insert into users(email,name,password_hash,kind,role,org_id) values($1,$2,'x',$3,$4,$5) returning id", [email, email.split("@")[0], kind, role, o]))[0].id;
const mv = (id: string, orgId: string, role: string): Viewer => ({ kind: "merchant", id, role, orgId });
const AG = () => ({ id: agent, role: "support_agent" }), MG = () => ({ id: mgr, role: "platform_admin" });
const sv = (id: string, role: string): Viewer => ({ kind: "staff", id, role });
const mk = (title = "Problème de paiement", extra: Partial<Parameters<typeof createTicket>[1]> = {}) => createTicket({ kind: "merchant_user", userId: owner, orgId: org, email: "owner@s1.dz", name: "Owner One" }, { subject: title, body: "Le paiement du client reste en attente depuis hier.", category: "payments", ...extra });
const mails = (to: string) => q<{ template: string; html: string }>("select template,html from email_messages where to_email=$1 order by created_at", [to]);

beforeAll(async () => {
  org = (await q<{ id: string }>("insert into organizations(name,status) values('S1','verified') returning id"))[0].id; org2 = (await q<{ id: string }>("insert into organizations(name,status) values('S2','verified') returning id"))[0].id;
  owner = await user(org, "owner@s1.dz", "owner", "merchant"); member = await user(org, "emp@s1.dz", "employee", "merchant"); other = await user(org2, "o@s2.dz", "owner", "merchant");
  agent = await user(null, "agent@staff.dz", "support_agent", "staff"); mgr = await user(null, "mgr@staff.dz", "platform_admin", "staff"); compl = await user(null, "comp@staff.dz", "compliance_admin", "staff");
  await q("insert into protection_policies(category,version,days) values('physical',1,7) on conflict do nothing");
});

describe("creation", () => {
  it("derives department/priority/SLA, numbers sequentially, stores history and emails the requester once", async () => {
    const a = await mk(), b = await mk("Autre sujet valide"); expect(a.number).toMatch(/^TKT-\d{6}$/); expect(num(b.number.slice(4))).toBe(num(a.number.slice(4)) + 1);
    const t = (await loadTicket(a.id))!; expect(t.department).toBe("payments"); expect(t.priority).toBe("high"); expect(t.status).toBe("open"); expect(t.token).toBeNull(); expect(CATEGORIES.security.priority).toBe("urgent");
    expect((await mails("owner@s1.dz")).filter((m) => m.template === "ticket_created")).toHaveLength(2); expect((await q("select 1 from ticket_events where ticket_id=$1 and kind='created'", [a.id])).length).toBe(1);
    expect(slaState(t, DEFAULT_SLA).firstDue.getTime() - new Date(t.created_at).getTime()).toBe(120 * 60_000);
  });
  it("validates input and enforces tenant-scoped resource links", async () => {
    await expect(mk("abc")).rejects.toThrow(/Objet/); await expect(mk("Sujet correct", { body: "court" })).rejects.toThrow(/Message/); await expect(mk("Sujet correct", { category: "hack" })).rejects.toThrow(/Catégorie/);
    const pid = (await q<{ id: string }>("insert into payments(org_id,amount_minor,status,fee_bps,fee_minor) values($1,5000,'succeeded',150,75) returning id", [org]))[0].id; const foreign = (await q<{ id: string }>("insert into payments(org_id,amount_minor,status,fee_bps,fee_minor) values($1,5000,'succeeded',150,75) returning id", [org2]))[0].id;
    const ok = await mk("Lien vers un paiement", { resource: { type: "payment", id: pid } }); expect((await loadTicket(ok.id))!.resource_id).toBe(pid);
    await expect(mk("Lien étranger", { resource: { type: "payment", id: foreign } })).rejects.toThrow(/introuvable pour votre compte/); await expect(mk("Lien mauvais", { resource: { type: "users", id: pid } })).rejects.toThrow(/invalide/);
  });
  it("customer tickets: secret token, honeypot, rate limit, order context from the tracking token", async () => {
    const pay = (await q<{ id: string }>("insert into payments(org_id,amount_minor,status,fee_bps,fee_minor) values($1,9000,'succeeded',150,135) returning id", [org]))[0].id; const ord = (await q<{ id: string; access_token: string }>("insert into orders(org_id,payment_id,category,policy_version,protection_days) values($1,$2,'physical',1,7) returning id,access_token", [org, pay]))[0];
    const c = await createTicket({ kind: "customer", email: "Buyer@Mail.dz", name: "Karim" }, { subject: "Commande non reçue", body: "Je n’ai rien reçu après 10 jours.", category: "disputes", resource: undefined }); expect(c.token).toMatch(/^[0-9a-f]{64}$/); expect(ticketUrl((await loadTicket(c.id))!)).toBe(`/support/t/${c.token}`);
    const e = (await mails("buyer@mail.dz"))[0]; expect(e.html).toContain(`/support/t/${c.token}`);
    const withOrder = await createTicket({ kind: "customer", email: "buyer2@mail.dz", name: "Lina", orderToken: ord.access_token }, { subject: "Question sur ma commande", body: "Pouvez-vous confirmer l’expédition ?", category: "general" }); const t = (await loadTicket(withOrder.id))!; expect(t.org_id).toBe(org); expect(t.resource_type).toBe("order"); expect(t.resource_id).toBe(ord.id);
    await expect(createTicket({ kind: "customer", email: "bot@x.dz", name: "bot", honeypot: "http://spam" }, { subject: "Spam spam spam", body: "Buy now buy now buy now", category: "general" })).rejects.toThrow(/refusée/);
    await expect(createTicket({ kind: "customer", email: "x@y.dz", name: "x", orderToken: "f".repeat(48) }, { subject: "Commande inconnue", body: "Message suffisamment long", category: "general" })).rejects.toThrow(/Commande introuvable/);
    for (let i = 0; i < 3; i++) await createTicket({ kind: "customer", email: "rate@x.dz", name: "r" }, { subject: `Demande numéro ${i}`, body: "Message suffisamment long", category: "general" });
    await expect(createTicket({ kind: "customer", email: "rate@x.dz", name: "r" }, { subject: "Quatrième demande", body: "Message suffisamment long", category: "general" })).rejects.toThrow(/Trop de demandes/);
  });
});

describe("access control", () => {
  it("merchant visibility follows ownership; customer tickets stay private; tokens grant only their own ticket", async () => {
    const t = await mk("Visibilité ticket"); const T = (await loadTicket(t.id))!;
    expect(await canView(T, mv(owner, org, "owner"))).toBe(true); expect(await canView(T, mv(member, org, "employee"))).toBe(false); expect(await canView(T, mv(member, org, "customer_support"))).toBe(true); expect(await canView(T, mv(other, org2, "owner"))).toBe(false);
    expect(await canView(T, sv(agent, "support_agent"))).toBe(true); expect(await canView(T, sv(compl, "compliance_admin"))).toBe(false);
    const c = await createTicket({ kind: "customer", email: "cust@x.dz", name: "C" }, { subject: "Ticket client privé", body: "Contenu confidentiel du client", category: "general" }); const CT = (await loadTicket(c.id))!;
    expect(await canView(CT, mv(owner, org, "owner"))).toBe(false); expect(await canView(CT, { kind: "token", token: c.token! })).toBe(true); expect(await canView(CT, { kind: "token", token: "0".repeat(64) })).toBe(false); expect(await canView(T, { kind: "token", token: c.token! })).toBe(false);
    expect(await loadByToken("nothex")).toBeNull(); expect((await loadByToken(c.token!))!.id).toBe(c.id);
    expect((await listForMerchant({ id: member, role: "employee", orgId: org })).every((x) => x.requester_user_id === member)).toBe(true); expect((await listForMerchant({ id: owner, role: "owner", orgId: org })).length).toBeGreaterThan(2);
  });
});

describe("conversation & lifecycle", () => {
  it("internal notes never reach requesters; staff reply emails, sets first response and waits for the requester", async () => {
    const t = await mk("Conversation test"); await addMessage(sv(agent, "support_agent"), t.id, { body: "Note interne : vérifier chez le partenaire", internal: true });
    const T0 = (await loadTicket(t.id))!; expect(T0.first_responded_at).toBeNull(); expect(T0.status).toBe("open");
    const r = await addMessage(sv(agent, "support_agent"), t.id, { body: "Bonjour, nous regardons cela immédiatement." }); const T1 = (await loadTicket(t.id))!; expect(T1.first_responded_at).toBeTruthy(); expect(T1.status).toBe("waiting_merchant"); expect(T1.sla_paused_at).toBeTruthy();
    expect((await messagesFor(T1, mv(owner, org, "owner"))).map((m) => m.body)).not.toContain("Note interne : vérifier chez le partenaire"); expect((await messagesFor(T1, sv(agent, "support_agent"))).length).toBe(3);
    expect((await mails("owner@s1.dz")).filter((m) => m.template === "ticket_reply").some((m) => m.html.includes("nous regardons cela"))).toBe(true); expect((await q("select 1 from notifications where user_id=$1 and title like $2", [owner, "%" + T1.number + "%"])).length).toBe(1); void r;
    await expect(addMessage(mv(owner, org, "owner"), t.id, { body: "Merci", internal: true })).rejects.toThrow(/réservées/); await expect(addMessage(mv(other, org2, "owner"), t.id, { body: "intrus" })).rejects.toThrow(/introuvable/);
    await addMessage(mv(owner, org, "owner"), t.id, { body: "Voici plus de détails." }); const T2 = (await loadTicket(t.id))!; expect(T2.status).toBe("open"); expect(T2.sla_paused_at).toBeNull(); expect(num(T2.sla_paused_seconds)).toBeGreaterThanOrEqual(0);
  });
  it("SLA pauses while waiting and resumes by extending due times; priority changes recompute", async () => {
    const pol = await slaPolicies(); const base = { priority: "normal" as const, first_responded_at: null, resolved_at: null, closed_at: null, created_at: new Date(Date.now() - 10 * 3600_000).toISOString() };
    const s1 = slaState({ ...base, sla_paused_at: null, sla_paused_seconds: "0" }, pol); expect(s1.firstBreached).toBe(true); expect(s1.resolutionBreached).toBe(false);
    expect(slaState({ ...base, sla_paused_at: new Date().toISOString(), sla_paused_seconds: "0" }, pol).firstBreached).toBe(false); // paused: cannot breach
    expect(slaState({ ...base, sla_paused_at: null, sla_paused_seconds: String(5 * 3600) }, pol).firstBreached).toBe(false); // 5h paused extends the 8h window past 10h
    expect(slaState({ ...base, first_responded_at: new Date().toISOString(), sla_paused_at: null, sla_paused_seconds: "0" }, pol).firstBreached).toBe(false);
    expect(slaState({ ...base, created_at: new Date(Date.now() - 100 * 3600_000).toISOString(), sla_paused_at: null, sla_paused_seconds: "0" }, pol).resolutionBreached).toBe(true);
    const t = await mk("SLA priorité"); await expect(setSla(MG(), "urgent", 3, 4)).rejects.toThrow(/invalide/); await setSla(MG(), "normal", 60, 600); expect((await slaPolicies()).normal).toEqual([60, 600]); await setSla(MG(), "normal", 480, 4320);
    await setPriority(AG(), t.id, "urgent"); expect(slaState((await loadTicket(t.id))!, await slaPolicies()).firstDue.getTime() - new Date((await loadTicket(t.id))!.created_at).getTime()).toBe(30 * 60_000);
  });
  it("assignment: take is atomic; only managers reassign to valid agents; status machine and closed handling", async () => {
    const t = await mk("Affectation test"); await takeTicket(AG(), t.id); expect((await loadTicket(t.id))!.status).toBe("assigned"); await expect(takeTicket(MG(), t.id)).rejects.toThrow(/déjà pris/);
    await expect(assignTicket(AG(), t.id, mgr)).rejects.toThrow(/Permission/); await assignTicket(MG(), t.id, mgr); expect((await loadTicket(t.id))!.assigned_to).toBe(mgr); await expect(assignTicket(MG(), t.id, owner)).rejects.toThrow(/Agent invalide/);
    await expect(takeTicket({ id: owner, role: "owner" }, t.id)).rejects.toThrow(/Permission/);
    await setStatus(AG(), t.id, "in_progress"); await setStatus(AG(), t.id, "resolved"); const R = (await loadTicket(t.id))!; expect(R.resolved_at).toBeTruthy(); expect((await mails("owner@s1.dz")).some((m) => m.template === "ticket_resolved")).toBe(true);
    await closeByRequester(mv(owner, org, "owner"), t.id); await expect(setStatus(AG(), t.id, "in_progress")).rejects.toThrow(/clos/);
    await addMessage(mv(owner, org, "owner"), t.id, { body: "Finalement le problème est revenu." }); expect((await loadTicket(t.id))!.status).toBe("open"); // reopened by the requester within the window
    await q("update tickets set status='closed', closed_at=now()-interval '20 days' where id=$1", [t.id]); await expect(addMessage(mv(owner, org, "owner"), t.id, { body: "Trop tard pour répondre" })).rejects.toThrow(/nouvelle demande/);
  });
  it("escalation bumps priority once, notes it internally and alerts managers; jobs auto-escalate breaches, auto-close resolved, remind idle requesters", async () => {
    const t = await mk("Escalade test"); await escalate(AG(), t.id, "Client très mécontent"); const E = (await loadTicket(t.id))!; expect(E.status).toBe("escalated"); expect(E.priority).toBe("urgent"); expect(E.escalated_at).toBeTruthy(); await expect(escalate(AG(), t.id, "Encore une fois")).rejects.toThrow(/non escaladable/); await expect(escalate(AG(), t.id, "x")).rejects.toThrow();
    expect((await messagesFor(E, mv(owner, org, "owner"))).some((m) => m.author_kind === "system")).toBe(false);
    const late = await mk("Retard résolution"); await q("update tickets set created_at=now()-interval '200 hours' where id=$1", [late.id]); const stale = await mk("Résolu depuis longtemps"); await setStatus(AG(), stale.id, "resolved"); await q("update tickets set resolved_at=now()-interval '10 days' where id=$1", [stale.id]);
    const idle = await mk("Attente retour"); await addMessage(sv(agent, "support_agent"), idle.id, { body: "Pouvez-vous confirmer ?" }); await q("update tickets set last_activity_at=now()-interval '4 days' where id=$1", [idle.id]);
    const r = await runSupportJobs(); expect(r.escalated).toBeGreaterThanOrEqual(1); expect(r.closed).toBeGreaterThanOrEqual(1); expect(r.reminded).toBeGreaterThanOrEqual(1); expect((await loadTicket(late.id))!.status).toBe("escalated"); expect((await loadTicket(stale.id))!.status).toBe("closed");
    const r2 = await runSupportJobs(); expect(r2.escalated).toBe(0); expect(r2.reminded).toBe(0); // idempotent
    expect((await q("select 1 from notifications where title like $1", [`Ticket escaladé%`])).length).toBeGreaterThan(0);
  });
  it("CSAT: only after resolution, 1-5, once, by the requester", async () => {
    const t = await mk("Évaluation test"); await expect(rate(mv(owner, org, "owner"), t.id, 5)).rejects.toThrow(/résolue/); await setStatus(AG(), t.id, "resolved"); await expect(rate(mv(owner, org, "owner"), t.id, 9)).rejects.toThrow(/1 à 5/); await expect(rate(sv(agent, "support_agent"), t.id, 5)).rejects.toThrow(/introuvable/); await expect(rate(mv(other, org2, "owner"), t.id, 5)).rejects.toThrow(/introuvable/);
    await rate(mv(owner, org, "owner"), t.id, 4, "Réactif"); await expect(rate(mv(owner, org, "owner"), t.id, 1)).rejects.toThrow(/Déjà/); expect((await loadTicket(t.id))!.csat_score).toBe(4); const st = await supportStats(); expect(st.csatCount).toBeGreaterThan(0); expect(st.csatAvg).not.toBeNull();
  });
});

describe("attachments", () => {
  it("validates type/size/count, encrypts at rest, quarantines malware, enforces access and restricted files", async () => {
    const t = await mk("Pièces jointes", { files: [{ name: "capture.png", data: PNG }, { name: "facture.pdf", data: PDF }] }); const T = (await loadTicket(t.id))!; const atts = await attachmentsFor(T, mv(owner, org, "owner")); expect(atts).toHaveLength(2); expect(atts.every((a) => a.downloadable)).toBe(true);
    expect(JSON.stringify(await q("select storage_key,dek_enc,sha256 from ticket_attachments where ticket_id=$1", [t.id]))).not.toContain("PDF");
    await expect(mk("Mauvais fichier", { files: [{ name: "x.pdf", data: Buffer.from("MZ\x90\x00 exe") }] })).rejects.toThrow(/non autorisé/); await expect(mk("Fichier vide ici", { files: [{ name: "x.png", data: Buffer.alloc(0) }] })).rejects.toThrow(/vide/);
    await expect(mk("Trop de fichiers", { files: Array(MAX_FILES + 1).fill({ name: "a.png", data: PNG }) })).rejects.toThrow(/Maximum/); await expect(mk("Fichier énorme", { files: [{ name: "big.pdf", data: Buffer.concat([PDF, Buffer.alloc(5 * 1024 * 1024)]) }] })).rejects.toThrow(/volumineux/);
    const q1 = await mk("Fichier infecté", { files: [{ name: "evil.png", data: EICAR }] }); expect(q1.rejected).toEqual(["evil.png"]); const qa = (await q<{ id: string }>("select id from ticket_attachments where ticket_id=$1", [q1.id]))[0]; expect(await readAttachment(sv(agent, "support_agent"), qa.id)).toBeNull();
    const id = atts[1].id; const got = await readAttachment(mv(owner, org, "owner"), id); expect(got!.data.equals(PDF)).toBe(true); expect(got!.mime).toBe("application/pdf");
    expect(await readAttachment(mv(other, org2, "owner"), id)).toBeNull(); expect(await readAttachment(mv(member, org, "employee"), id)).toBeNull(); expect(await readAttachment(sv(agent, "support_agent"), id)).not.toBeNull(); expect(await readAttachment(sv(compl, "compliance_admin"), id)).toBeNull();
    const rs = await mk("Pièce sensible", { files: [{ name: "cni.pdf", data: PDF }], sensitiveFiles: true }); const ra = (await q<{ id: string }>("select id from ticket_attachments where ticket_id=$1", [rs.id]))[0].id;
    expect(await readAttachment(sv(agent, "support_agent"), ra)).toBeNull(); expect(await readAttachment(sv(mgr, "platform_admin"), ra)).not.toBeNull(); expect(await readAttachment(mv(owner, org, "owner"), ra)).not.toBeNull(); // uploader keeps access
    expect((await attachmentsFor((await loadTicket(rs.id))!, sv(agent, "support_agent")))[0].downloadable).toBe(false); expect((await q("select 1 from audit_logs where action='support.attachment_accessed'")).length).toBeGreaterThan(1);
    await expect(q("delete from ticket_attachments")).rejects.toThrow();
  });
  it("replies can carry files; customers reach their own through the token", async () => {
    const c = await createTicket({ kind: "customer", email: "att@x.dz", name: "Att" }, { subject: "Photo du colis", body: "Voici la photo du colis abîmé.", category: "disputes", files: [{ name: "colis.png", data: PNG }] });
    const tv: Viewer = { kind: "token", token: c.token! }; const a = (await attachmentsFor((await loadTicket(c.id))!, tv))[0]; expect((await readAttachment(tv, a.id))!.data.equals(PNG)).toBe(true); expect(await readAttachment({ kind: "token", token: "a".repeat(64) }, a.id)).toBeNull();
    const r = await addMessage(tv, c.id, { body: "Voici une seconde image.", files: [{ name: "2.png", data: PNG }] }); expect(r.rejected).toEqual([]); expect(await attachmentsFor((await loadTicket(c.id))!, tv)).toHaveLength(2);
  });
});

describe("inbox, canned responses, immutability", () => {
  it("filters, searches and reports stats", async () => {
    const a = await mk("Recherche mot-clé zébra"); await takeTicket(AG(), a.id);
    expect((await inbox({ q: "zébra" })).map((r) => r.id)).toContain(a.id); expect((await inbox({ q: "ticket introuvable zzz" }))).toHaveLength(0); expect((await inbox({ q: "100%_\\" })).length).toBe(0);
    expect((await inbox({ assignee: "me", me: agent })).every((r) => r.assigned_to === agent)).toBe(true); expect((await inbox({ assignee: "none" })).every((r) => !r.assigned_to)).toBe(true); expect((await inbox({ priority: "urgent" })).every((r) => r.priority === "urgent")).toBe(true);
    expect((await inbox({ status: "active" })).every((r) => !["resolved", "closed"].includes(r.status))).toBe(true); expect((await inbox({ sla: "breached" })).every((r) => r.sla.firstBreached || r.sla.resolutionBreached)).toBe(true);
    const s = await supportStats(); expect(s.open).toBeGreaterThan(5); expect(s.unassigned).toBeGreaterThan(0);
  });
  it("canned responses are managed by managers only", async () => {
    await expect(saveCanned(AG(), { title: "Accusé", body: "Bonjour, bien reçu." })).rejects.toThrow(/Permission/); const id = await saveCanned(MG(), { title: "Accusé de réception", body: "Bonjour, nous avons bien reçu votre demande.", department: "payments" });
    await saveCanned(MG(), { id, title: "Accusé v2", body: "Bonjour, nous traitons votre demande." }); expect((await q<{ title: string }>("select title from canned_responses where id=$1", [id]))[0].title).toBe("Accusé v2"); await toggleCanned(MG(), id); expect((await q<{ active: boolean }>("select active from canned_responses where id=$1", [id]))[0].active).toBe(false); await expect(saveCanned(MG(), { title: "x", body: "yyyyyy" })).rejects.toThrow(/Titre/);
  });
  it("messages and history are append-only", async () => { await expect(q("update ticket_messages set body='x'")).rejects.toThrow(); await expect(q("delete from ticket_messages")).rejects.toThrow(); await expect(q("update ticket_events set detail='x'")).rejects.toThrow(); });
  it("billing/reminder jobs unaffected", async () => { await runBilling(); });
});
void ({} as Ticket);
