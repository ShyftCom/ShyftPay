export const dynamic = "force-dynamic";
/** Liveness: the process is up. Does not touch the database (so a DB outage doesn't restart-loop the pod). */
export function GET() { return Response.json({ status: "ok" }, { headers: { "cache-control": "no-store" } }); }
