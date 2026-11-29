import { notFound } from "next/navigation";
import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { money, dt } from "@/lib/format";
import { Shell, Badge } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import { CARRIERS, orderEligibility } from "@/lib/protection";
import { shipOrder, settleRequest, merchantMessage } from "../../../actions";
export default async function OrderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("merchant", "payments:read");
  const { id } = await params; const { m } = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const o = (await q<Record<string, string>>("select o.*,p.amount_minor,p.refunded_minor,p.description,p.status pstatus from orders o join payments p on p.id=o.payment_id where o.id=$1 and o.org_id=$2", [id, u.org_id]))[0];
  if (!o) notFound();
  const ships = await q<{ id: string; carrier: string; tracking: string; status: string }>("select id,carrier,tracking,status from shipments where order_id=$1 order by created_at", [id]);
  const disp = await q<{ id: string; category: string; status: string; description: string }>("select id,category,status,description from disputes where order_id=$1 order by created_at desc", [id]);
  const msgs = await q<{ dispute_id: string; author: string; body: string; created_at: string }>("select dispute_id,author,body,created_at from dispute_messages where dispute_id in (select id from disputes where order_id=$1) order by created_at", [id]);
  const st = (await q<{ status: string; amount_minor: string }>("select status,amount_minor from settlements where order_id=$1", [id]))[0];
  const el = await orderEligibility(id);
  return (
    <Shell title={`Commande · ${o.description ?? o.id.slice(0, 8)}`} nav={merchantNav} user={u}>
      {m && <p className="mb-4 rounded bg-brand-50 p-3 text-sm">{m}</p>}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="card space-y-2 text-sm"><h2 className="font-medium">Résumé</h2>
          <div>Montant : {money(o.amount_minor)} · remboursé {money(o.refunded_minor)}</div>
          <div>Livraison : <Badge s={o.status} /></div>
          <div>Politique : {o.category}, {o.protection_days} j (v{o.policy_version}) — fin de protection : {o.protection_ends_at ? dt(o.protection_ends_at) : "après livraison confirmée"}</div>
          <div className="pt-2"><h3 className="font-medium">Règlement</h3>
            {st ? <div><Badge s={st.status} /> {money(st.amount_minor)}</div> : el.ok ? <div className="text-emerald-700">Éligible : {money(el.net)}</div> : <ul className="list-disc pl-5 text-zinc-600">{el.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
            {!st && el.ok && can(u.role, "settlements:request") && <form action={settleRequest.bind(null, id)} className="mt-2"><button className="btn">Demander le règlement</button></form>}
            <p className="mt-1 text-xs text-zinc-500">Le transfert réel est exécuté par le partenaire financier. Ici : confirmation sandbox.</p></div></div>
        <div className="card space-y-3 text-sm"><h2 className="font-medium">Expéditions</h2>
          {ships.map((s) => <div key={s.id} className="flex justify-between"><span>{s.carrier} · <span className="font-mono">{s.tracking}</span></span><Badge s={s.status} /></div>)}
          {!ships.length && <p className="text-zinc-500">Aucune expédition.</p>}
          {can(u.role, "orders:manage") && ["succeeded", "partially_refunded"].includes(o.pstatus) && (
            <form action={shipOrder.bind(null, id)} className="flex gap-2"><select name="carrier" className="input">{CARRIERS.map((c) => <option key={c}>{c}</option>)}</select><input name="tracking" className="input" placeholder="N° de suivi" required minLength={3} /><button className="btn">Expédier</button></form>)}
          <p className="text-xs text-zinc-500">La livraison n’est jamais auto-déclarée : elle doit être confirmée par le transporteur (simulateur sandbox côté admin).</p></div>
      </div>
      {disp.map((d) => (
        <div key={d.id} className="card mt-4 space-y-2 text-sm"><div className="flex items-center gap-2"><h2 className="font-medium">Litige · {d.category}</h2><Badge s={d.status} /></div>
          {msgs.filter((x) => x.dispute_id === d.id).map((x, i) => <div key={i} className="rounded bg-zinc-50 p-2"><b>{x.author}</b> · {dt(x.created_at)}<div>{x.body}</div></div>)}
          {["open", "under_review"].includes(d.status) && can(u.role, "disputes:respond") && <form action={merchantMessage.bind(null, id, d.id)} className="flex gap-2"><input name="body" className="input" placeholder="Votre réponse / preuve" required maxLength={2000} /><button className="btn">Répondre</button></form>}</div>))}
    </Shell>);
}
