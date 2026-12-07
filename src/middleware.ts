import { NextResponse, type NextRequest } from "next/server";
import { buildCsp } from "@/lib/csp";
/** Per-request CSP nonce. The policy is set on the *request* too, which is how Next.js learns the nonce and stamps it on its inline/bootstrap scripts. Every page is dynamically rendered (the root layout reads cookies), so a per-request nonce is available everywhere.
 *  /embed/pay/[id] (hosted card fields) may be framed only by the paying merchant's registered origins; lookup failure or no registered origin = same-origin only (fail closed). */
export async function middleware(req: NextRequest) {
  const nonce = btoa(crypto.randomUUID()); let ancestors: string[] | undefined;
  if (req.nextUrl.pathname.startsWith("/embed/")) {
    ancestors = []; const id = /^\/embed\/pay\/([0-9a-f-]{36})$/.exec(req.nextUrl.pathname)?.[1];
    if (id) { try { const r = await fetch(`${req.nextUrl.origin}/api/embed-origins/${id}`, { cache: "no-store", signal: AbortSignal.timeout(3000) }); if (r.ok) { const j = (await r.json()) as { origins?: unknown }; if (Array.isArray(j.origins)) ancestors = j.origins.filter((o): o is string => typeof o === "string"); } } catch { /* fail closed */ } }
  }
  const csp = buildCsp(nonce, process.env.NODE_ENV === "production", ancestors);
  const h = new Headers(req.headers); h.set("x-nonce", nonce); h.set("content-security-policy", csp);
  const res = NextResponse.next({ request: { headers: h } }); res.headers.set("content-security-policy", csp); return res;
}
export const config = { matcher: [{ source: "/((?!api/|_next/static|_next/image|favicon).*)", missing: [{ type: "header", key: "next-router-prefetch" }, { type: "header", key: "purpose", value: "prefetch" }] }] };
