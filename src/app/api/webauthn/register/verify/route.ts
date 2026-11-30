import { verifyRegistration } from "@/lib/webauthn";
import { notifyUser } from "@/lib/notify";
import { gate, json, requireUserForPasskey, fail } from "../../_util";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const rp = await gate(req, "regver", 20); if (rp instanceof Response) return rp;
  const u = await requireUserForPasskey(); if (u instanceof Response) return u;
  let b: { response?: never; name?: string }; try { b = await req.json(); } catch { return json({ error: "bad_request" }, 400); }
  if (!b.response) return json({ error: "bad_request" }, 400);
  try {
    const name = await verifyRegistration(u, b.response, String(b.name ?? ""), rp);
    await notifyUser(u.id, { category: "security", template: "passkey_added", data: { name }, url: "/security", inApp: { title: "Clé d’accès ajoutée", body: name } });
    return json({ ok: true, name });
  } catch (e) { return fail(e); }
}
