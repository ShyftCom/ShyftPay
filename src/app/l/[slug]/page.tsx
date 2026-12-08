import { notFound } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { getLink, linkAmount, linkState, countView } from "@/lib/commerce";
import { money } from "@/lib/format";
import { getT } from "@/lib/i18n";
import { Sandbox, LangSwitch } from "@/components/ui";
import PayTheme from "@/components/PayTheme";
import { linkPay } from "../../commerce-actions";
export default async function LinkPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ e?: string }> }) {
  const { slug } = await params; const { e } = await searchParams; const { t, lang } = await getT();
  const l = await getLink(slug); if (!l) notFound();
  const st = linkState(l); if (st === "ok" && !e) countView(l.id).catch(() => undefined);
  return (
    <div className="mx-auto mt-12 max-w-md space-y-4 px-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><span className="flex items-center gap-2 font-semibold text-brand-700"><ShieldCheck size={18} /> ShyftPay</span><span className="flex items-center gap-2"><PayTheme initial={l.theme} /><LangSwitch /><Sandbox /></span></div>
      <div className="card"><div className="text-sm text-zinc-500">{l.org}</div><div className="text-3xl font-semibold font-mono tabular-nums">{money(linkAmount(l), "DZD", lang)}</div><div className="text-sm text-zinc-600">{[l.product ?? l.description, l.quantity > 1 ? `× ${l.quantity}` : null].filter(Boolean).join(" ")}</div></div>
      {e && <p className="rounded bg-rose-50 p-3 text-sm text-rose-700">{e}</p>}
      {st !== "ok" ? <p className="card text-sm text-zinc-600">{st === "exhausted" ? "Ce lien a déjà été utilisé." : st === "expired" ? "Ce lien a expiré." : "Ce lien n’est plus actif."}</p> : (
        <form action={linkPay.bind(null, slug)} className="card space-y-3">
          <div><label className="label">{t("c.email")}{l.require_email && " *"}</label><input className="input" name="email" type="email" required={l.require_email} autoComplete="email" /></div>
          <div><label className="label">Code promo</label><input className="input" name="coupon" maxLength={30} autoComplete="off" /></div>
          <button className="btn w-full">{t("ck.pay")}</button><p className="text-xs text-zinc-500">{t("ck.note")}</p></form>)}
    </div>);
}
