import { loginOptions } from "@/lib/webauthn";
import { gate, json, fail } from "../../_util";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const rp = await gate(req, "logopt", 30); if (rp instanceof Response) return rp;
  try { return json(await loginOptions(rp)); } catch (e) { return fail(e); }
}
