import { verifyLogin } from "@/lib/webauthn";
import { createSession } from "@/lib/auth";
import { q } from "@/lib/db";
import { gate, json, fail } from "../../_util";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const rp = await gate(req, "logver", 20); if (rp instanceof Response) return rp;
  let b: { response?: never }; try { b = await req.json(); } catch { return json({ error: "bad_request" }, 400); }
  if (!b.response) return json({ error: "bad_request" }, 400);
  try {
    const uid = await verifyLogin(b.response, rp);
    const kind = (await q<{ kind: string }>("select kind from users where id=$1", [uid]))[0]?.kind;
    await createSession(uid, true); // a user-verified passkey is two factors in one: the session is MFA-complete and counts as a fresh step-up
    return json({ ok: true, redirect: kind === "staff" ? "/admin" : kind === "customer" ? "/account" : "/dashboard" });
  } catch (e) { return fail(e); }
}
