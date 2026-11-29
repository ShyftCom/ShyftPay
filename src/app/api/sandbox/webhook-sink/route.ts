// DEV ONLY receiver to try webhooks locally. 404 in production.
type L = { at: string; event: string; sig: string; attempt: string; body: string };
const log = ((globalThis as unknown as { __sink?: L[] }).__sink ??= []); // shared across dev module instances
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  if (process.env.NODE_ENV === "production") return new Response("Not found", { status: 404 });
  const body = (await req.text()).slice(0, 4000);
  log.unshift({ at: new Date().toISOString(), event: req.headers.get("shyftpay-event-id") ?? "", sig: (req.headers.get("shyftpay-signature") ?? "").replace(/v1=([0-9a-f]{8})[0-9a-f]+/g, "v1=$1…"), attempt: req.headers.get("shyftpay-delivery-attempt") ?? "", body });
  log.length = Math.min(log.length, 20);
  return new Response("ok");
}
export async function GET() { return process.env.NODE_ENV === "production" ? new Response("Not found", { status: 404 }) : Response.json(log); }
