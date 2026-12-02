import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { Shell } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import { activeTransfer, eligibleSuccessors, DELAY_HOURS, EXPIRY_DAYS } from "@/lib/ownership";
import { initiateAction, cancelOwnershipAction, acceptOwnershipAction, declineOwnershipAction } from "@/lib/ownership-actions";
import { dt } from "@/lib/format";
import { getLang } from "@/lib/i18n";
export const dynamic = "force-dynamic";
export default async function Ownership({ searchParams }: { searchParams: Promise<{ m?: string; e?: string }> }) {
  const u = await requireUser("merchant"); const { m, e } = await searchParams; const lang = await getLang();
  const t = await activeTransfer(u.org_id!); const isOwner = u.role === "owner"; const cands = isOwner && !t ? await eligibleSuccessors(u.org_id!, u.id) : [];
  return (<Shell title="Propriété de l’entreprise" nav={merchantNav} user={u}><div className="mx-auto max-w-2xl space-y-4">
    {m && <p role="status" className="rounded bg-emerald-50 p-3 text-sm text-emerald-800">{m}</p>}{e && <p role="alert" className="rounded bg-rose-50 p-3 text-sm text-rose-700">{e}</p>}
    {t && <div className="card space-y-2 text-sm"><h2 className="font-semibold">Transfert en cours</h2>
      <p>De <b>{t.from_name}</b> vers <b>{t.to_name}</b> — statut : <b>{t.status === "pending" ? "en attente d’acceptation" : "accepté, délai de sécurité"}</b></p>
      <p className="text-zinc-600">{t.status === "pending" ? `Expire le ${dt(t.expires_at, lang)}.` : `Prend effet le ${dt(t.effective_at ?? t.expires_at, lang)}. Le propriétaire actuel peut encore l’annuler.`}</p>
      <div className="flex gap-2">{t.to_user === u.id && t.status === "pending" && <><form action={acceptOwnershipAction}><input type="hidden" name="id" value={t.id} /><button className="btn">Accepter</button></form><form action={declineOwnershipAction}><input type="hidden" name="id" value={t.id} /><button className="btn-ghost">Refuser</button></form></>}
        {t.from_user === u.id && <form action={cancelOwnershipAction}><input type="hidden" name="id" value={t.id} /><button className="btn-ghost">Annuler le transfert</button></form>}</div></div>}
    {isOwner && !t && <form action={initiateAction} className="card space-y-3 text-sm"><h2 className="font-semibold">Transférer la propriété</h2>
      <p className="text-zinc-600">Le nouveau propriétaire doit être un membre actif avec email vérifié et authentification à deux facteurs. Il doit accepter (sous {EXPIRY_DAYS()} jours), puis un délai de sécurité de {DELAY_HOURS()} h s’applique pendant lequel vous pouvez annuler. Vous deviendrez administrateur.</p>
      <div><label className="label" htmlFor="to">Nouveau propriétaire</label><select id="to" className="input" name="to" required><option value="">—</option>{cands.map((c) => <option key={c.id} value={c.id} disabled={!c.eligible}>{c.name} ({c.email}){!c.verified ? " — email non vérifié" : !c.mfa ? " — 2FA requise" : ""}</option>)}</select></div>
      <div><label className="label" htmlFor="pw">Votre mot de passe</label><input id="pw" className="input" name="password" type="password" required autoComplete="current-password" /></div>
      <div><label className="label" htmlFor="why">Motif (facultatif)</label><input id="why" className="input" name="reason" maxLength={200} /></div><button className="btn">Envoyer la demande</button></form>}
    {!isOwner && !t && <p className="card text-sm text-zinc-600">Seul le propriétaire peut transférer la propriété.</p>}
    <Link className="text-sm text-brand-600" href="/dashboard/team">← Équipe</Link>
  </div></Shell>);
}
