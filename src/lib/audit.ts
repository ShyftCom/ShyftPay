import { q, type Tx } from "./db";

/** Appends an audit record. The hash chain (prev_hash/hash) is computed by a database trigger under an advisory lock, so it is race-free and independent of application code. */
export async function audit(a: { actorId?: string | null; role?: string | null; action: string; resource?: string; resourceId?: string; meta?: Record<string, unknown> }, tx?: Tx) {
  await q("insert into audit_logs(actor_id,actor_role,action,resource,resource_id,meta) values($1,$2,$3,$4,$5,$6)", [a.actorId ?? null, a.role ?? null, a.action, a.resource ?? null, a.resourceId ?? null, JSON.stringify(a.meta ?? {})], tx);
}
/** Recomputes the chain. Rows written before the trigger existed (v=1) are only checked for linkage. */
export async function verifyAuditChain() {
  const bad = await q<{ id: string; why: string }>(
    `with o as (select *, lag(hash) over (order by coalesce(seq, id)) lh from audit_logs)
     select id, case when prev_hash is distinct from coalesce(lh,'genesis') then 'broken link' else 'bad hash' end why from o
     where prev_hash is distinct from coalesce(lh,'genesis')
        or (v >= 2 and hash <> encode(sha256(convert_to(concat_ws('|', prev_hash, actor_id::text, actor_role, action, resource, resource_id, meta::text, to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US')), 'UTF8')), 'hex'))
     order by coalesce(seq, id) limit 5`);
  const n = (await q<{ n: string }>("select count(*) n from audit_logs"))[0].n;
  return { ok: bad.length === 0, checked: Number(n), firstBroken: bad[0] ? { id: Number(bad[0].id), why: bad[0].why } : null };
}
