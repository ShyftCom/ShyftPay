import { NextResponse, type NextRequest } from "next/server";
import { buildCsp } from "@/lib/csp";
/** Per-request CSP nonce. The policy is set on the *request* too, which is how Next.js learns the nonce and stamps it on its inline/bootstrap scripts. Every page is dynamically rendered (the root layout reads the language cookie), so nonces always apply. */
export function middleware(req: NextRequest) {
  const nonce = btoa(crypto.randomUUID()), csp = buildCsp(nonce, process.env.NODE_ENV === "production");
  const h = new Headers(req.headers); h.set("x-nonce", nonce); h.set("content-security-policy", csp);
  const res = NextResponse.next({ request: { headers: h } }); res.headers.set("content-security-policy", csp); return res;
}
export const config = { matcher: [{ source: "/((?!api/|_next/static|_next/image|favicon).*)", missing: [{ type: "header", key: "next-router-prefetch" }, { type: "header", key: "purpose", value: "prefetch" }] }] };
