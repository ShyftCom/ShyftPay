import { notFound } from "next/navigation";
import { q } from "@/lib/db";
import { money, dt } from "@/lib/format";
import { Badge, Sandbox, LangSwitch } from "@/components/ui";
import ThemeToggle from "@/components/ThemeToggle";
import Logo from "@/components/Logo";
import { pick, type L3 } from "@/lib/site";
const l = (fr: string, en: string, ar: string): L3 => ({ fr, en, ar });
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
  const x = (v: L3) => pick(v, lang);
  const ends = o.protection_ends_at ? new Date(o.protection_ends_at) : null;
  const left = ends && !expired ? Math.max(0, ends.getTime() - Date.now()) : 0;
  const dd = Math.floor(left / 86_400_000), hh = Math.floor((left % 86_400_000) / 3_600_000), mm = Math.floor((left % 3_600_000) / 60_000);
  const total = num(o.protection_days) * 86_400_000; const pct = total && left ? Math.min(100, Math.round(((total - left) / total) * 100)) : expired ? 100 : 0;
  const shippedYet = ships.length > 0 || ["shipped", "delivered"].includes(o.status);
  const steps: [L3, boolean, boolean][] = [
    [l("Payé", "Paid", "مدفوع"), true, false],
    [l("Expédié", "Shipped", "تم الشحن"), shippedYet, !shippedYet],
    [l("Livré", "Delivered", "تم التسليم"), o.status === "delivered", shippedYet && o.status !== "delivered"],
    [l("Fin de la protection", "Protection ends", "انتهاء الحماية"), !!expired, o.status === "delivered" && !expired],
    [l("Réglé au vendeur", "Settled to the seller", "تمت التسوية للبائع"), settled, false],
  ];
  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-[1120px] flex-wrap items-center justify-between gap-3 px-6 py-5">
        <div className="flex items-center gap-3"><span className="flex size-[38px] items-center justify-center rounded-full bg-primary-fixed text-[13px] font-bold text-primary">{o.org.slice(0, 2).toUpperCase()}</span><span className="flex flex-col"><strong className="text-[15px]">{o.org}</strong><span className="flex items-center gap-1 text-xs text-on-surface-variant"><ShieldCheck size={13} className="text-tertiary" /> {t("tr.title")}</span></span></div>
        <span className="flex items-center gap-2"><LangSwitch /><ThemeToggle /><Sandbox /></span>
      </header>
      <main className="mx-auto flex max-w-[1120px] flex-col gap-[18px] px-6 pb-6 text-sm">
        {m && <p className="rounded-xl bg-primary-fixed p-3 text-on-surface">{m}</p>}
        <div className="sp-rise flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-1.5"><span className="sp-eb">{x(l("Commande", "Order", "طلب"))} · {o.description ?? "—"}</span><h1 className="page-h1">{o.status === "delivered" ? x(l("Votre commande est livrée", "Your order was delivered", "تم تسليم طلبك")) : shippedYet ? x(l("Votre commande est en route", "Your order is on its way", "طلبك في الطريق")) : x(l("Votre paiement est protégé", "Your payment is protected", "دفعتك محمية"))}</h1><span className="text-[15px] text-on-surface-variant">{x(l("Un problème ? Signalez-le avant la fin de la protection.", "Something wrong? Report it before protection ends.", "هل توجد مشكلة؟ أبلغ عنها قبل انتهاء الحماية."))}</span></div>
          <Badge s={o.status} />
        </div>
        {ends && !settled && <div className="sp-panel sp-tk flex flex-wrap items-center justify-between gap-6 bg-surface-container-low p-6">
          <div className="flex max-w-xl flex-1 flex-col gap-2"><span className="sp-eb">{expired ? t("tr.ended") : x(l("Fin de la protection dans", "Protection ends in", "تنتهي الحماية خلال"))}</span>
            {!expired && <div className="flex items-baseline gap-3">{([[dd, x(l("jours", "days", "أيام"))], [hh, "h"], [mm, "min"]] as const).map(([v, u], i) => <span key={i} className="flex items-baseline gap-1"><span className="mono text-[40px] font-semibold tracking-[-0.04em]">{v}</span><span className="text-[13px] text-on-surface-variant">{u}</span></span>)}</div>}
            <span className="text-on-surface-variant">{t("tr.protection")} {expired ? t("tr.ended") : `${t("tr.until")} ${dt(o.protection_ends_at, lang)}`}</span>
            <div className="h-2 overflow-hidden rounded-full bg-surface-container-high"><div className="h-full rounded-full bg-[image:var(--sp-grad)]" style={{ width: `${pct}%` }} /></div></div>
          <div className="flex flex-col items-end gap-1"><span className="sp-eb">{x(l("Montant", "Amount", "المبلغ"))}</span><span className="mono text-[30px] font-semibold tracking-[-0.04em]">{money(o.amount_minor, "DZD", lang)}</span>{num(o.refunded_minor) > 0 && <span className="text-on-surface-variant">{t("tr.refunded")} {money(o.refunded_minor, "DZD", lang)}</span>}</div>
        </div>}
        <div className="flex flex-wrap items-start gap-5">
          <div className="flex min-w-0 flex-[1.2_1_440px] flex-col gap-4">
            <section className="sp-panel flex flex-col gap-3 bg-surface-container-low p-[22px]"><span className="sp-eb">{x(l("Suivi", "Tracking", "التتبع"))}</span>
              <ol className="flex flex-col">{steps.map(([lb, done, now], i) => <li key={i} className="flex gap-3"><div className="flex flex-col items-center"><span className={`flex size-[26px] items-center justify-center rounded-full ${done ? "bg-tertiary/15 text-tertiary" : now ? "bg-primary-fixed" : "border-[1.5px] border-dashed border-outline-variant"}`}>{done ? <span aria-hidden="true" className="material-symbols-outlined text-[15px]">check</span> : now ? <span className="size-2.5 rounded-full bg-primary" /> : null}</span>{i < steps.length - 1 && <span className={`my-1 min-h-[18px] w-0.5 flex-1 ${done ? "bg-tertiary" : "bg-outline-variant"}`} />}</div><strong className={`pb-3.5 pt-0.5 text-sm ${done || now ? "text-on-surface" : "text-on-surface-variant"}`}>{x(lb)}</strong></li>)}</ol>
              {ships.map((sh, i) => <div key={i} className="mono flex flex-wrap items-center gap-2 text-[12.5px] text-on-surface-variant">{sh.carrier} · {sh.tracking} · <Badge s={sh.status} /></div>)}
            </section>
            <section className="sp-panel flex flex-col gap-1 bg-surface-container-low p-[22px]"><span className="sp-eb">{o.org}</span><span className="mono text-[26px] font-semibold tracking-[-0.04em]">{money(o.amount_minor, "DZD", lang)}</span><span>{o.description}</span><span className="flex items-center gap-2">{t("tr.delivery")} <Badge s={o.status} /></span></section>
          </div>
          <div className="flex min-w-0 flex-[1_1_360px] flex-col gap-4">
            {d && <section className="sp-panel flex flex-col gap-2.5 bg-surface-container-low p-[22px]"><div className="flex items-center gap-2"><strong className="text-[15px]">{t("tr.dispute")}</strong><Badge s={d.status} /></div>
              {msgs.map((mm2, i) => <div key={i} className={`max-w-[90%] rounded-[14px] px-3.5 py-2.5 ${mm2.author === "customer" ? "ms-auto bg-primary-fixed" : "bg-surface-container-high"}`}><div className="mono mb-0.5 text-[11.5px] text-on-surface-variant">{mm2.author} · {dt(mm2.created_at, lang)}</div><div>{mm2.body}</div></div>)}
              {active && <form action={customerMessage.bind(null, token, d.id)} className="flex gap-2"><input name="body" className="input" required maxLength={2000} placeholder={t("tr.add")} /><button className="btn">{t("c.send")}</button></form>}</section>}
            {canOpen && <form action={customerDispute.bind(null, token)} className="sp-panel flex flex-col gap-3 bg-surface-container-low p-[22px]"><span className="sp-eb">{t("tr.report")}</span>
              <label className="label" htmlFor="tr-cat">{x(l("Ce qui s’est passé", "What happened", "ماذا حدث"))}</label>
              <select id="tr-cat" name="category" className="input"><option value="non_delivery">{t("tr.c.non_delivery")}</option><option value="damaged">{t("tr.c.damaged")}</option><option value="wrong_item">{t("tr.c.wrong_item")}</option><option value="missing_items">{t("tr.c.missing_items")}</option><option value="not_as_described">{t("tr.c.not_as_described")}</option><option value="other">{t("tr.c.other")}</option></select>
              <label className="label" htmlFor="tr-desc">{x(l("Décrivez le problème", "Describe the problem", "صف المشكلة"))}</label>
              <textarea id="tr-desc" name="description" className="input" rows={4} required minLength={10} maxLength={2000} placeholder={t("tr.describe")} /><button className="btn w-full">{t("tr.open")}</button>
              <span className="text-xs text-on-surface-variant">{x(l("Le paiement reste bloqué pendant l’examen du dossier.", "The payment stays frozen while the case is reviewed.", "تبقى الدفعة مجمّدة أثناء مراجعة الملف."))}</span></form>}
          </div>
        </div>
        <p className="text-xs text-on-surface-variant">{t("tr.private")} <a className="auth-link underline" href={`/support?order=${token}`}>{x(l("Contacter le support", "Contact support", "اتصل بالدعم"))}</a></p>
      </main>
      <footer className="mx-auto flex max-w-[1120px] items-center gap-2 px-6 pb-8 text-xs text-on-surface-variant">{x(l("Paiements sécurisés par", "Payments secured by", "مدفوعات مؤمّنة بواسطة"))} <Logo className="h-5 w-auto" /></footer>
    </div>);
}
const num = (v: unknown) => Number(v ?? 0);
