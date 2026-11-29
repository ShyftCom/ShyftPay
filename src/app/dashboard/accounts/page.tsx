import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { money, dt } from "@/lib/format";
import { getT } from "@/lib/i18n";
import { Shell, Badge } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import SecretForm from "@/components/SecretForm";
import { subAccountUsage, mask } from "@/lib/banking";
import { getBankingProvider } from "@/lib/banking-provider";
import { linkAccountAction, verifyAccountAction, defaultAccountAction, syncAccountAction, disableAccountAction, newSubAccount } from "../../banking-actions";
export default async function Accounts({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("merchant", "banking:read"); const { t, lang } = await getT(); const { m } = await searchParams; const manage = can(u.role, "banking:manage"); const prov = getBankingProvider();
  const accs = await q<{ id: string; institution_code: string; iname: string; kind: string; holder_name: string; last4: string; nickname: string | null; status: string; is_default: boolean; partner_balance_minor: string | null; balance_at: string | null }>("select a.id,a.institution_code,i.name iname,a.kind,a.holder_name,a.last4,a.nickname,a.status,a.is_default,a.partner_balance_minor,a.balance_at from bank_accounts a join institutions i on i.code=a.institution_code where a.org_id=$1 order by a.created_at desc", [u.org_id]);
  const insts = await q<{ code: string; name: string }>("select code,name from institutions where integration_status<>'not_integrated' and (capabilities->>'linking')::boolean order by name");
  const txs = await q<{ account_id: string; description: string; amount_minor: string; booked_at: string }>("select account_id,description,amount_minor,booked_at from bank_transactions where account_id in (select id from bank_accounts where org_id=$1) order by booked_at desc limit 15", [u.org_id]);
  const subs = await subAccountUsage(u.org_id!);
  return (
    <Shell title={t("nav.accounts")} nav={merchantNav} user={u}>
      {m && <p className="mb-4 rounded bg-brand-50 p-3 text-sm">{m}</p>}
      <p className={`mb-4 rounded p-3 text-sm ${prov ? "bg-amber-50 text-amber-800" : "bg-rose-50 text-rose-800"}`}>{prov ? "Partenaire bancaire SANDBOX : aucun compte réel n’est contacté. ShyftPay ne détient pas vos fonds et ne stocke jamais vos identifiants bancaires : la liaison passe par le flux autorisé du partenaire." : "Aucun partenaire bancaire autorisé n’est configuré : les opérations bancaires sont indisponibles."}</p>
      {manage && <section className="card mb-6 space-y-3 text-sm"><h2 className="font-medium">Lier un compte</h2>
        <SecretForm action={linkAccountAction} className="grid items-end gap-3 md:grid-cols-5"><div><label className="label">Établissement</label><select className="input" name="institution" required>{insts.map((i) => <option key={i.code} value={i.code}>{i.name}</option>)}</select></div><div><label className="label">Type</label><select className="input" name="kind"><option value="bank">Compte bancaire (RIB)</option><option value="ccp">CCP</option></select></div>
          <div><label className="label">Titulaire</label><input className="input" name="holder" required minLength={3} /></div><div><label className="label">N° de compte</label><input className="input font-mono" name="number" required inputMode="numeric" autoComplete="off" /></div><div><label className="label">Surnom</label><input className="input" name="nickname" maxLength={60} /></div><button className="btn md:col-span-5 md:w-fit">Lier (MFA)</button></SecretForm>
        <p className="text-xs text-zinc-500">Établissements disponibles : uniquement ceux activés par l’administration (intégration sandbox). Les autres ne sont pas supposés compatibles.</p></section>}
      <div className="space-y-3">{accs.map((a) => (
        <div key={a.id} className={`card space-y-2 text-sm ${a.status === "disabled" ? "opacity-60" : ""}`}><div className="flex flex-wrap items-center gap-2"><b>{a.nickname ?? a.iname}</b><span className="text-zinc-500">{a.iname} · {a.kind.toUpperCase()}</span><span className="font-mono">{mask(a.last4)}</span><Badge s={a.status === "verified" ? "verified" : a.status === "disabled" ? "rejected" : "pending"} />{a.is_default && <span className="rounded bg-brand-100 px-1.5 text-xs text-brand-700">règlement par défaut</span>}<span className="text-zinc-500">{a.holder_name}</span></div>
          {a.status === "verified" && <div className="flex flex-wrap items-center gap-3"><span>Solde partenaire (sandbox) : <b className="font-mono tabular-nums">{a.partner_balance_minor !== null ? money(a.partner_balance_minor, "DZD", lang) : "—"}</b>{a.balance_at && <span className="text-xs text-zinc-500"> · au {dt(a.balance_at, lang)}</span>}</span><span className="text-xs text-zinc-400">(rapporté par le partenaire — distinct du grand livre interne ShyftPay)</span>
            {manage && <span className="ml-auto flex gap-2"><form action={syncAccountAction.bind(null, a.id)}><button className="btn-ghost !py-1 text-xs">Actualiser</button></form>{!a.is_default && <form action={defaultAccountAction.bind(null, a.id)}><button className="btn-ghost !py-1 text-xs">Par défaut (MFA)</button></form>}<form action={disableAccountAction.bind(null, a.id)}><button className="text-xs text-rose-600 underline">Désactiver</button></form></span>}</div>}
          {a.status === "pending_verification" && manage && <form action={verifyAccountAction.bind(null, a.id)} className="flex flex-wrap items-end gap-2"><div><label className="label">Code de vérification de propriété</label><input className="input !w-40 font-mono" name="code" required inputMode="numeric" maxLength={6} autoComplete="one-time-code" /></div><button className="btn">Vérifier</button><span className="text-xs text-zinc-500">5 essais maximum.</span></form>}
          {txs.filter((x) => x.account_id === a.id).slice(0, 4).map((x, i) => <div key={i} className="flex justify-between border-t pt-1 text-xs"><span>{x.description} · {dt(x.booked_at, lang)}</span><span className={`font-mono tabular-nums ${Number(x.amount_minor) < 0 ? "text-rose-700" : "text-emerald-700"}`}>{money(x.amount_minor, "DZD", lang)}</span></div>)}</div>))}
        {!accs.length && <p className="text-sm text-zinc-500">Aucun compte lié.</p>}</div>
      <section className="card mt-6 space-y-3 text-sm"><h2 className="font-medium">Sous-comptes internes (budgets)</h2><p className="text-xs text-zinc-500">Enregistrements d’organisation pour classer vos virements : ce ne sont <b>pas</b> des comptes bancaires et ils ne détiennent aucun fonds.</p>
        {manage && <form action={newSubAccount} className="grid items-end gap-2 md:grid-cols-4"><input className="input" name="name" placeholder="Nom (ex: Marketing)" required minLength={2} /><input className="input" name="category" placeholder="Catégorie" /><input className="input" name="budget" type="number" step="0.01" min="0" placeholder="Budget (DZD)" /><button className="btn">Créer</button></form>}
        {subs.map((s) => <div key={s.id} className="flex items-center justify-between border-t pt-2"><span><b>{s.name}</b> <span className="text-zinc-500">{s.category}</span></span><span className="font-mono tabular-nums">{money(s.used, "DZD", lang)} / {money(s.budget_minor, "DZD", lang)}</span></div>)}</section>
    </Shell>);
}
