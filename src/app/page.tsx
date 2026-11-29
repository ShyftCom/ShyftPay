import Link from "next/link";
import { ShieldCheck, Link2, Landmark, Truck, KeyRound, Lock } from "lucide-react";
import { Sandbox, LangSwitch } from "@/components/ui";
import ThemeToggle from "@/components/ThemeToggle";
import { getT } from "@/lib/i18n";
export default async function Home() {
  const { t } = await getT();
  const feats = [[ShieldCheck, "l.f1"], [Link2, "l.f2"], [Landmark, "l.f3"], [Truck, "l.f4"], [KeyRound, "l.f5"], [Lock, "l.f6"]] as const;
  return (
    <div>
      <header className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 p-4 md:p-6">
        <div className="flex items-center gap-2 text-lg font-semibold text-brand-700"><ShieldCheck /> ShyftPay</div>
        <div className="flex flex-wrap items-center gap-2 md:gap-3"><LangSwitch /><ThemeToggle /><Sandbox /><Link className="btn-ghost" href="/login">{t("c.signin")}</Link><Link className="btn" href="/register">{t("l.become")}</Link></div>
      </header>
      <section className="mx-auto max-w-4xl px-6 py-20 text-center">
        <h1 className="text-5xl font-bold tracking-tight text-brand-900">{t("l.title")}</h1>
        <p className="mt-5 text-lg text-zinc-600">{t("l.sub")}</p>
        <div className="mt-8 flex justify-center gap-3"><Link className="btn" href="/register">{t("l.cta1")}</Link><Link className="btn-ghost" href="/login">{t("c.signin")}</Link></div>
      </section>
      <section className="mx-auto grid max-w-6xl gap-4 px-6 pb-20 md:grid-cols-3">
        {feats.map(([I, k]) => <div key={k} className="card"><I className="text-brand-600" /><h3 className="mt-3 font-semibold">{t(`${k}t`)}</h3><p className="mt-1 text-sm text-zinc-600">{t(`${k}d`)}</p></div>)}
      </section>
      <footer className="border-t p-6 text-center text-xs text-zinc-500">{t("l.footer")} · © ShyftPay</footer>
    </div>);
}
