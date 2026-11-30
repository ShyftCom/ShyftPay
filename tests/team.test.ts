import { describe, it, expect, beforeAll } from "vitest";
import { q } from "@/lib/db";
import { inviteMember, acceptInvite, inviteInfo, revokeInvite, changeRole, removeMember, reactivateMember, listTeam, canManageRole, TeamError, type Actor } from "@/lib/team";
import { can } from "@/lib/rbac";

let org: string, org2: string, owner: Actor, admin: Actor, finance: Actor, other: Actor;
const mkUser = async (o: string, email: string, role: string) => (await q<{ id: string }>("insert into users(email,name,password_hash,kind,role,org_id,email_verified_at) values($1,$1,'x','merchant',$2,$3,now()) returning id", [email, role, o]))[0].id;
const tokenFor = async (to: string) => { const m = (await q<{ html: string }>("select html from email_messages where to_email=$1 and template='team_invite' order by created_at desc limit 1", [to]))[0]; return /\/invite\/([0-9a-f]{64})/.exec(m.html)?.[1] ?? ""; };
const err = async (p: Promise<unknown>) => p.then(() => null, (e) => e);
beforeAll(async () => {
  org = (await q<{ id: string }>("insert into organizations(name,status) values('Acme','verified') returning id"))[0].id; org2 = (await q<{ id: string }>("insert into organizations(name,status) values('Other','verified') returning id"))[0].id;
  owner = { id: await mkUser(org, "o@acme.dz", "owner"), role: "owner", org_id: org, name: "Olivia" }; admin = { id: await mkUser(org, "a@acme.dz", "administrator"), role: "administrator", org_id: org, name: "Adam" };
  finance = { id: await mkUser(org, "f@acme.dz", "finance_manager"), role: "finance_manager", org_id: org }; other = { id: await mkUser(org2, "x@other.dz", "owner"), role: "owner", org_id: org2 };
});

describe("invitations", () => {
  it("invites by email, stores only a token hash and emails a single-use link", async () => {
    await inviteMember(owner, "New.Hire@Acme.dz ", "accountant");
    const t = await tokenFor("new.hire@acme.dz"); expect(t).toHaveLength(64);
    expect((await q("select 1 from team_invitations where token_hash=$1", [t])).length).toBe(0); // plaintext token never stored
    expect((await inviteInfo(t))?.business).toBe("Acme"); expect((await inviteInfo(t))?.role).toBe("accountant");
  });
  it("accepting creates a verified member with the invited role, once", async () => {
    const t = await tokenFor("new.hire@acme.dz"); const uid = await acceptInvite(t, "New Hire", "correct horse battery");
    const u = (await q<{ role: string; org_id: string; kind: string; v: boolean }>("select role,org_id,kind,email_verified_at is not null v from users where id=$1", [uid]))[0];
    expect(u).toMatchObject({ role: "accountant", org_id: org, kind: "merchant", v: true });
    expect(await err(acceptInvite(t, "Again", "another long password"))).toBeInstanceOf(TeamError); expect(await inviteInfo(t)).toBeNull();
    expect((await q("select 1 from audit_logs where action='team.invite_accepted'")).length).toBe(1);
  });
  it("concurrent acceptance of one link creates exactly one account", async () => {
    await inviteMember(owner, "race@acme.dz", "employee"); const t = await tokenFor("race@acme.dz");
    const rs = await Promise.allSettled([acceptInvite(t, "R One", "password-number-1"), acceptInvite(t, "R Two", "password-number-2")]);
    expect(rs.filter((r) => r.status === "fulfilled")).toHaveLength(1); expect((await q("select 1 from users where email='race@acme.dz'")).length).toBe(1);
  });
  it("rejects expired, revoked, malformed, weak-password and existing-email cases", async () => {
    await inviteMember(owner, "exp@acme.dz", "employee"); const t = await tokenFor("exp@acme.dz");
    await q("update team_invitations set expires_at=now()-interval '1 minute' where lower(email)='exp@acme.dz'"); expect(await inviteInfo(t)).toBeNull(); expect(await err(acceptInvite(t, "Ex Pired", "long-enough-pass"))).toBeInstanceOf(TeamError);
    await inviteMember(owner, "rev@acme.dz", "employee"); const id = (await q<{ id: string }>("select id from team_invitations where lower(email)='rev@acme.dz'"))[0].id; const tr = await tokenFor("rev@acme.dz");
    await revokeInvite(owner, id); expect(await err(acceptInvite(tr, "Rev Oked", "long-enough-pass"))).toBeInstanceOf(TeamError);
    await inviteMember(owner, "weak@acme.dz", "employee"); const tw = await tokenFor("weak@acme.dz"); expect(await err(acceptInvite(tw, "Weak Pw", "short"))).toBeInstanceOf(TeamError); expect(await inviteInfo(tw)).not.toBeNull();
    expect(await err(acceptInvite("zz", "Bad Token", "long-enough-pass"))).toBeInstanceOf(TeamError);
    expect(await err(inviteMember(owner, "o@acme.dz", "employee"))).toBeInstanceOf(TeamError); // already a user
  });
  it("re-inviting invalidates the previous link", async () => {
    await inviteMember(owner, "twice@acme.dz", "employee"); const t1 = await tokenFor("twice@acme.dz");
    await q("update email_messages set created_at=created_at-interval '1 hour' where to_email='twice@acme.dz'"); await inviteMember(owner, "twice@acme.dz", "read_only"); const t2 = await tokenFor("twice@acme.dz");
    expect(t1).not.toBe(t2); expect(await inviteInfo(t1)).toBeNull(); expect((await inviteInfo(t2))?.role).toBe("read_only"); expect((await listTeam(org)).invites.filter((i) => i.email === "twice@acme.dz")).toHaveLength(1);
  });
});

describe("privilege rules", () => {
  it("owner role is never grantable; only the owner can grant/modify administrators", async () => {
    expect(await err(inviteMember(owner, "boss@acme.dz", "owner"))).toBeInstanceOf(TeamError);
    expect(await err(inviteMember(admin, "adm2@acme.dz", "administrator"))).toBeInstanceOf(TeamError); await inviteMember(owner, "adm2@acme.dz", "administrator");
    expect(canManageRole("administrator", "administrator")).toBe(false); expect(canManageRole("owner", "owner")).toBe(false); expect(canManageRole("owner", "administrator")).toBe(true);
    expect(await err(changeRole(admin, finance.id, "administrator"))).toBeInstanceOf(TeamError); expect(await err(changeRole(admin, owner.id, "employee"))).toBeInstanceOf(TeamError);
  });
  it("members without team:manage cannot invite or change anything; no self-edits; no cross-org edits", async () => {
    expect(can("finance_manager", "team:manage")).toBe(false); expect(await err(inviteMember(finance, "z@acme.dz", "employee"))).toBeInstanceOf(TeamError);
    expect(await err(changeRole(owner, owner.id, "employee"))).toBeInstanceOf(TeamError); expect(await err(removeMember(admin, admin.id))).toBeInstanceOf(TeamError);
    expect(await err(removeMember(other, finance.id))).toBeInstanceOf(TeamError); expect(await err(changeRole(other, finance.id, "employee"))).toBeInstanceOf(TeamError);
  });
  it("role change is audited; removal disables the account and kills sessions; reactivation restores", async () => {
    await changeRole(owner, finance.id, "accountant"); expect((await q<{ role: string }>("select role from users where id=$1", [finance.id]))[0].role).toBe("accountant");
    await q("insert into sessions(id,user_id,expires_at) values('s-team-1',$1,now()+interval '1 day')", [finance.id]);
    await removeMember(admin, finance.id); expect((await q("select 1 from sessions where user_id=$1", [finance.id])).length).toBe(0); expect((await q<{ d: string | null }>("select disabled_at d from users where id=$1", [finance.id]))[0].d).not.toBeNull();
    await reactivateMember(admin, finance.id); expect((await q<{ d: string | null }>("select disabled_at d from users where id=$1", [finance.id]))[0].d).toBeNull();
    for (const a of ["team.invited", "team.role_changed", "team.member_removed", "team.member_reactivated"]) expect((await q("select 1 from audit_logs where action=$1", [a])).length, a).toBeGreaterThan(0);
  });
  it("a disabled user's existing session no longer resolves", async () => {
    await q("insert into sessions(id,user_id,expires_at,mfa_ok) values('s-team-2',$1,now()+interval '1 day',true)", [finance.id]); await removeMember(owner, finance.id);
    expect((await q("select 1 from sessions s join users u on u.id=s.user_id where s.id='s-team-2' and u.disabled_at is null")).length).toBe(0);
  });
});
