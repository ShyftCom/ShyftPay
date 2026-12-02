import { describe, it, expect, beforeAll } from "vitest";
import { q } from "@/lib/db";
import { changePassword, PasswordError } from "@/lib/authmail";
import { hashPassword, verifyPassword } from "@/lib/auth-hash";
import { homeFor } from "@/lib/redirect";

const err = (p: Promise<unknown>) => p.then(() => null, (e) => e as Error);
const mkUser = async (email: string, kind = "customer") => (await q<{ id: string }>("insert into users(email,name,password_hash,kind,role,email_verified_at) values($1,'P User',$2,$3,$4,now()) returning id", [email, await hashPassword("old-password-123"), kind, kind === "customer" ? "customer" : "owner"]))[0].id;
const session = (id: string, user: string) => q("insert into sessions(id,user_id,expires_at,mfa_ok) values($1,$2,now()+interval '1 day',true)", [id, user]);
const hashOf = async (id: string) => (await q<{ h: string }>("select password_hash h from users where id=$1", [id]))[0].h;
let u1: string;
beforeAll(async () => { u1 = await mkUser("pw1@x.dz"); });

describe("self-service password change", () => {
  it("requires the current password; keeps this session, signs out the others, emails and audits", async () => {
    await session("keep", u1); await session("drop1", u1); await session("drop2", u1);
    await changePassword(u1, "old-password-123", "brand-new-password-456", "keep");
    expect(await verifyPassword(await hashOf(u1), "brand-new-password-456")).toBe(true); expect(await verifyPassword(await hashOf(u1), "old-password-123")).toBe(false);
    expect((await q<{ id: string }>("select id from sessions where user_id=$1", [u1])).map((r) => r.id)).toEqual(["keep"]);
    expect((await q("select 1 from email_messages where to_email='pw1@x.dz' and template='password_changed'")).length).toBe(1);
    expect((await q("select 1 from audit_logs where action='auth.password_changed' and actor_id=$1", [u1])).length).toBe(1);
  });
  it("rejects wrong current, unchanged, short and email-as-password without touching the hash", async () => {
    const u = await mkUser("pw2@x.dz"), before = await hashOf(u);
    for (const [cur, next, re] of [["wrong-password-000", "brand-new-password-456", /actuel incorrect/], ["old-password-123", "old-password-123", /différent/], ["old-password-123", "short", /10 caractères/], ["old-password-123", "PW2@x.dz", /10 caractères|email/], ["old-password-123", "pw2@x.dz-extra!", null]] as const) {
      const e = await err(changePassword(u, cur, next, null)); if (re) { expect(e).toBeInstanceOf(PasswordError); expect(e!.message).toMatch(re); } else expect(e).toBeNull();
      if (re) expect(await hashOf(u)).toBe(before);
    }
    expect((await q("select 1 from audit_logs where action='auth.password_change_failed' and actor_id=$1", [u])).length).toBe(1);
  });
  it("is throttled against current-password guessing and refuses disabled accounts", async () => {
    const u = await mkUser("pw3@x.dz"); for (let i = 0; i < 5; i++) await err(changePassword(u, "nope-nope-nope-1", "brand-new-password-456", null));
    expect((await err(changePassword(u, "old-password-123", "brand-new-password-456", null)))!.message).toMatch(/Trop de tentatives/);
    const d = await mkUser("pw4@x.dz"); await q("update users set disabled_at=now() where id=$1", [d]); expect(await err(changePassword(d, "old-password-123", "brand-new-password-456", null))).toBeInstanceOf(PasswordError);
  });
});

describe("post-verification landing", () => {
  it("each account kind lands on its own home (customers no longer get the merchant dashboard)", () => {
    expect(homeFor("customer")).toBe("/account"); expect(homeFor("merchant")).toBe("/dashboard"); expect(homeFor("staff")).toBe("/admin"); expect(homeFor(null)).toBe("/login"); expect(homeFor(undefined)).toBe("/login");
  });
});
