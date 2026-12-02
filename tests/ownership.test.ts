import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import { q } from "@/lib/db";
import { hashPassword } from "@/lib/auth-hash";
import { initiateTransfer, acceptTransfer, cancelTransfer, declineTransfer, applyTransfer, expireTransfer, activeTransfer, eligibleSuccessors, OwnershipError } from "@/lib/ownership";
import { runDue } from "@/lib/workflow";
import { resetLimit } from "@/lib/ratelimit";

process.env.OWNERSHIP_TRANSFER_DELAY_HOURS = "0";
const PW = "owner-password-123"; let n = 0;
const org = async () => (await q<{ id: string }>("insert into organizations(name,status) values($1,'verified') returning id", [`Biz ${++n}`]))[0].id;
const uu = async (o: string, role: string, o2: { verified?: boolean; mfa?: boolean } = {}) => { const email = `u${++n}@own.dz`; const r = await q<{ id: string }>("insert into users(email,name,password_hash,kind,role,org_id,email_verified_at,totp_enabled) values($1,$1,$2,'merchant',$3,$4,$5,$6) returning id", [email, await hashPassword(PW), role, o, o2.verified === false ? null : new Date().toISOString(), o2.mfa !== false]); return { id: r[0].id, role, org_id: o, email }; };
const err = (p: Promise<unknown>) => p.then(() => null, (e) => e as Error);
const roleOf = async (id: string) => (await q<{ role: string }>("select role from users where id=$1", [id]))[0].role;
const status = async (id: string) => (await q<{ status: string }>("select status from ownership_transfers where id=$1", [id]))[0].status;
let o: string, owner: Awaited<ReturnType<typeof uu>>, admin: typeof owner, member: typeof owner;
beforeEach(async () => { o = await org(); owner = await uu(o, "owner"); admin = await uu(o, "administrator"); member = await uu(o, "employee"); await resetLimit(`owntx:${owner.id}`); });

describe("starting a transfer", () => {
  it("only the owner, with the right password, to an active verified member with 2FA, one at a time", async () => {
    expect(await err(initiateTransfer(admin, member.id, PW))).toBeInstanceOf(OwnershipError); expect(await err(initiateTransfer(owner, owner.id, PW))).toBeInstanceOf(OwnershipError);
    expect((await err(initiateTransfer(owner, admin.id, "wrong-password")))!.message).toMatch(/Mot de passe/); expect((await q("select 1 from audit_logs where action='ownership.initiate_denied' and actor_id=$1", [owner.id])).length).toBe(1);
    const noMfa = await uu(o, "employee", { mfa: false }), unverified = await uu(o, "employee", { verified: false }), stranger = await uu(await org(), "owner");
    expect((await err(initiateTransfer(owner, noMfa.id, PW)))!.message).toMatch(/deux facteurs/); expect((await err(initiateTransfer(owner, unverified.id, PW)))!.message).toMatch(/vérifié/); expect(await err(initiateTransfer(owner, stranger.id, PW))).toBeInstanceOf(OwnershipError);
    const id = await initiateTransfer(owner, admin.id, PW, "départ à la retraite"); expect(await status(id)).toBe("pending"); await resetLimit(`owntx:${owner.id}`); expect((await err(initiateTransfer(owner, member.id, PW)))!.message).toMatch(/déjà en cours/);
    const el = await eligibleSuccessors(o, owner.id); expect(el.find((x) => x.id === noMfa.id)!.eligible).toBe(false); expect(el.find((x) => x.id === admin.id)!.eligible).toBe(true);
    expect((await q("select 1 from email_messages where to_email=$1 and template='ownership_request'", [admin.email])).length).toBe(1); expect((await q("select 1 from email_messages where to_email=$1 and template='ownership_notice'", [owner.email])).length).toBeGreaterThan(0);
    expect((await q("select 1 from workflow_runs where type='ownership_transfer' and key=$1", [id])).length).toBe(1);
  });
  it("passkey-only 2FA counts, and password guessing is throttled", async () => {
    const pk = await uu(o, "employee", { mfa: false }); await q("insert into webauthn_credentials(user_id,credential_id,public_key,name) values($1,'c1','k','p')", [pk.id]); const id = await initiateTransfer(owner, pk.id, PW); expect(await status(id)).toBe("pending"); await cancelTransfer(owner, id);
    for (let i = 0; i < 5; i++) await err(initiateTransfer(owner, admin.id, "bad-password-xx")); expect((await err(initiateTransfer(owner, admin.id, PW)))!.message).toMatch(/Trop de tentatives/);
  });
});

describe("acceptance, cooling-off and application", () => {
  it("full flow through the durable workflow: accept -> timer -> roles swap atomically (old owner becomes administrator)", async () => {
    const id = await initiateTransfer(owner, admin.id, PW); await runDue(); expect((await q<{ status: string }>("select status from workflow_runs where type='ownership_transfer' and key=$1", [id]))[0].status).toBe("waiting");
    expect(await err(acceptTransfer(member, id))).toBeInstanceOf(OwnershipError); expect(await err(acceptTransfer(owner, id))).toBeInstanceOf(OwnershipError); // only the designated successor
    await acceptTransfer(admin, id); expect(await status(id)).toBe("accepted"); expect(await roleOf(owner.id)).toBe("owner"); // nothing changes until the timer fires
    await runDue(); await runDue(); await runDue(); expect(await status(id)).toBe("completed");
    expect(await roleOf(admin.id)).toBe("owner"); expect(await roleOf(owner.id)).toBe("administrator"); expect((await q("select 1 from users where org_id=$1 and role='owner'", [o])).length).toBe(1);
    for (const a of ["ownership.initiated", "ownership.accepted", "ownership.completed"]) expect((await q("select 1 from audit_logs where action=$1", [a])).length, a).toBeGreaterThan(0);
    expect(await activeTransfer(o)).toBeNull(); expect(await applyTransfer(id)).toBe("noop"); // idempotent
  });
  it("the cooling-off delay is honoured and the owner can cancel during it", async () => {
    process.env.OWNERSHIP_TRANSFER_DELAY_HOURS = "24"; const id = await initiateTransfer(owner, admin.id, PW); await runDue(); await acceptTransfer(admin, id); await runDue(); await runDue();
    expect(await status(id)).toBe("accepted"); expect(await applyTransfer(id)).toBe("noop"); expect(await roleOf(admin.id)).toBe("administrator");
    expect(await err(cancelTransfer(admin, id))).toBeInstanceOf(OwnershipError); await cancelTransfer(owner, id); expect(await status(id)).toBe("cancelled");
    expect((await q<{ status: string }>("select status from workflow_runs where type='ownership_transfer' and key=$1", [id]))[0].status).toBe("cancelled"); expect(await roleOf(owner.id)).toBe("owner"); process.env.OWNERSHIP_TRANSFER_DELAY_HOURS = "0";
  });
  it("decline, expiry, and re-validation at application time never leave a half-done transfer", async () => {
    let id = await initiateTransfer(owner, admin.id, PW); await declineTransfer(admin, id); expect(await status(id)).toBe("declined");
    id = await initiateTransfer(owner, admin.id, PW); await runDue(); await q("update ownership_transfers set expires_at=now()-interval '1 minute' where id=$1", [id]); expect(await err(acceptTransfer(admin, id))).toBeInstanceOf(OwnershipError); expect(await expireTransfer(id)).toBe(true); expect(await status(id)).toBe("expired");
    id = await initiateTransfer(owner, admin.id, PW); await acceptTransfer(admin, id); await q("update users set disabled_at=now() where id=$1", [admin.id]); expect(await applyTransfer(id)).toBe("cancelled"); expect(await status(id)).toBe("cancelled"); expect(await roleOf(owner.id)).toBe("owner"); expect(await roleOf(admin.id)).toBe("administrator");
    await q("update users set disabled_at=null where id=$1", [admin.id]); id = await initiateTransfer(owner, admin.id, PW); await acceptTransfer(admin, id); await q("update users set totp_enabled=false where id=$1", [admin.id]); expect(await applyTransfer(id)).toBe("cancelled");
  });
  it("applying twice concurrently completes exactly once", async () => {
    const id = await initiateTransfer(owner, admin.id, PW); await acceptTransfer(admin, id); const rs = await Promise.all([applyTransfer(id), applyTransfer(id)]);
    expect(rs.filter((r) => r === "completed")).toHaveLength(1); expect((await q("select 1 from users where org_id=$1 and role='owner'", [o])).length).toBe(1); expect(await roleOf(admin.id)).toBe("owner");
  });
});
