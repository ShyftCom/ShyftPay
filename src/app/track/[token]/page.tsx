import { notFound } from "next/navigation";
import { q } from "@/lib/db";
import { money, dt } from "@/lib/format";
import { Badge, Sandbox, LangSwitch } from "@/components/ui";
import { customerDispute, customerMessage } from "../../actions";
import { ShieldCheck } from "lucide-react";
import { getT } from "@/lib/i18n";
export default async function Track({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ m?: string }> }) {
  const { token } = await params; const { m } = await searchParams; const { t, lang } = await getT();
  if (!/^[0-9a-f]{64}$/.test(token)) notFound();
  const o = (await q<Record<string, string>>("select o.*,p.amount_minor,p.refunded_minor,p.description,g.name org from orders o join payments p on p.id=o.payment_id join organizations g on g.id=o.org_id where o.access_token=$1", [token]))[0];
  if (!o) notFound();
  const ships = await q<{ carrier: string; tracking: string; status: string }>("select carrier,tracking,status from shipments where order_id=$1", [o.id]);
  const d = (await q<{ id: string; status: string; category: string }>("select id,status,category from disputes where order_id=$1 order by created_at desc limit 1", [o.id]))[0];
  const msgs = d ? await q<{ author: string; body: string; created_at: string }>("select author,body,created_at from dispute_messages where dispute_id=$1 order by created_at", [d.id]) : [];
  const settled = (await q("select 1 from settlements where order_id=$1 and status='confirmed'", [o.id])).length > 0;
  const active = d && ["open", "under_review"].includes(d.status);
  const expired = o.protection_ends_at && new Date(o.protection_ends_at) < new Date();
  const canOpen = !d || !active ? !settled && !expired && !active : false;
  return (
    <div className="mx-auto mt-10 max-w-lg space-y-4 px-4 pb-10 text-sm">
      <div className="flex items-center justify-between"><span className="flex items-center gap-2 font-semibold text-brand-700"><ShieldCheck size={18} /> {t("tr.title")}</span><span className="flex items-center gap-2"><LangSwitch /><Sandbox /></span></div>
      {m && <p className="rounded bg-brand-50 p-3">{m}</p>}
      <div className="card space-y-1"><div className="text-zinc-500">{o.org}</div><div className="text-xl font-semibold">{money(o.amount_minor, "DZD", lang)}</div><div>{o.description}</div>
        <div>{t("tr.delivery")} <Badge s={o.status} /></div>
        <div>{t("tr.protection")} {o.protection_ends_at ? (expired ? t("tr.ended") : `${t("tr.until")} ${dt(o.protection_ends_at, lang)}`) : `${o.protection_days} ${t("tr.after")}`}</div>
        {num(o.refunded_minor) > 0 && <div>{t("tr.refunded")} {money(o.refunded_minor, "DZD", lang)}</div>}
        {ships.map((s, i) => <div key={i} className="text-zinc-600">{s.carrier} · {s.tracking} · <Badge s={s.status} /></div>)}</div>
      {d && <div className="card space-y-2"><div className="flex gap-2"><b>{t("tr.dispute")}</b><Badge s={d.status} /></div>
        {msgs.map((x, i) => <div key={i} className="rounded bg-zinc-50 p-2"><b>{x.author}</b> · {dt(x.created_at, lang)}<div>{x.body}</div></div>)}
        {active && <form action={customerMessage.bind(null, token, d.id)} className="flex gap-2"><input name="body" className="input" required maxLength={2000} placeholder={t("tr.add")} /><button className="btn">{t("c.send")}</button></form>}</div>}
      {canOpen && <form action={customerDispute.bind(null, token)} className="card space-y-3"><b>{t("tr.report")}</b>
        <select name="category" className="input"><option value="non_delivery">{t("tr.c.non_delivery")}</option><option value="damaged">{t("tr.c.damaged")}</option><option value="wrong_item">{t("tr.c.wrong_item")}</option><option value="missing_items">{t("tr.c.missing_items")}</option><option value="not_as_described">{t("tr.c.not_as_described")}</option><option value="other">{t("tr.c.other")}</option></select>
        <textarea name="description" className="input" rows={4} required minLength={10} maxLength={2000} placeholder={t("tr.describe")} /><button className="btn w-full">{t("tr.open")}</button></form>}
      <p className="text-xs text-zinc-500">{t("tr.private")} <a className="text-brand-600 underline" href={`/support?order=${token}`}>Contacter le support</a></p>
    </div>);
}
const num = (v: unknown) => Number(v ?? 0);
