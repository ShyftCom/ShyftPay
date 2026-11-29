import { notFound } from "next/navigation";
import { q } from "@/lib/db";
import { money } from "@/lib/format";
import { Sandbox, LangSwitch } from "@/components/ui";
import { pay, authDecision } from "../../actions";
import { ShieldCheck } from "lucide-react";
import { getT } from "@/lib/i18n";
type P = { id: string; amount_minor: string; currency: string; status: string; description: string | null; org: string };
export default async function Checkout({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ s?: string; err?: string }> }) {
  const { id } = await params; const { err } = await searchParams; const { t, lang } = await getT();
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const p = (await q<P>("select p.id,p.amount_minor,p.currency,p.status,p.description,o.name org from payments p join organizations o on o.id=p.org_id where p.id=$1", [id]))[0];
  if (!p) notFound();
  const open = ["requires_payment_method", "failed"].includes(p.status);
  const tok = (await q<{ access_token: string }>("select access_token from orders where payment_id=$1", [id]))[0]?.access_token;
  return (
    <div className="mx-auto mt-12 max-w-md space-y-4 px-4">
      <div className="flex items-center justify-between"><span className="flex items-center gap-2 font-semibold text-brand-700"><ShieldCheck size={18} /> ShyftPay</span><Sandbox /><LangSwitch /></div>
      <div className="card"><div className="text-sm text-zinc-500">{p.org}</div><div className="text-3xl font-semibold">{money(p.amount_minor, p.currency, lang)}</div><div className="text-sm text-zinc-600">{p.description}</div></div>
      {err && <p className="rounded bg-rose-50 p-3 text-sm text-rose-700">{err}</p>}
      {open && (
        <form action={pay.bind(null, id)} className="card space-y-3">
          {p.status === "failed" && <p className="rounded bg-rose-50 p-2 text-sm text-rose-700">{t("ck.declined")}</p>}
          <label className="label">{t("ck.test")}</label>
          <select name="card" className="input">
            <option value="0000000000000001">0000 0000 0000 0001 — OK</option>
            <option value="0000000000000002">0000 0000 0000 0002 — Declined</option>
            <option value="0000000000000003">0000 0000 0000 0003 — 3-D Secure</option>
          </select>
          <button className="btn w-full">{t("ck.pay")} {money(p.amount_minor, p.currency, lang)}</button>
          <p className="text-xs text-zinc-500">{t("ck.note")}</p>
        </form>)}
      {p.status === "requires_authentication" && (
        <div className="card space-y-3"><p className="text-sm">{t("ck.3ds")}</p>
          <div className="flex gap-2"><form action={authDecision.bind(null, id, true)}><button className="btn">{t("ck.approve")}</button></form><form action={authDecision.bind(null, id, false)}><button className="btn-ghost">{t("ck.deny")}</button></form></div></div>)}
      {["succeeded", "partially_refunded", "refunded"].includes(p.status) && <p className="card text-emerald-700">{t("ck.ok")}{tok && <> <a className="underline" href={`/track/${tok}`}>{t("ck.track")}</a></>}</p>}
    </div>);
}
