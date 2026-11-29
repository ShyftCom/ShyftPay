import { createHash } from "node:crypto";
import { q, type Tx } from "./db";

export async function audit(a: { actorId?: string | null; role?: string | null; action: string; resource?: string; resourceId?: string; meta?: Record<string, unknown> }, tx?: Tx) {
  const prev = (await q<{ hash: string }>("select hash from audit_logs order by id desc limit 1", [], tx))[0]?.hash ?? "genesis";
  const payload = JSON.stringify([prev, a.actorId, a.action, a.resource, a.resourceId, a.meta ?? {}, Date.now()]);
  const hash = createHash("sha256").update(payload).digest("hex");
  await q("insert into audit_logs(actor_id,actor_role,action,resource,resource_id,meta,prev_hash,hash) values($1,$2,$3,$4,$5,$6,$7,$8)",
    [a.actorId ?? null, a.role ?? null, a.action, a.resource ?? null, a.resourceId ?? null, JSON.stringify(a.meta ?? {}), prev, hash], tx);
}
