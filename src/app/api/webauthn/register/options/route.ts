import { registrationOptions } from "@/lib/webauthn";
import { gate, json, requireUserForPasskey, fail } from "../../_util";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const rp = await gate(req, "regopt", 20); if (rp instanceof Response) return rp;
  const u = await requireUserForPasskey(); if (u instanceof Response) return u;
  try { return json(await registrationOptions(u, rp)); } catch (e) { return fail(e); }
}
