import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { Shell } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import { listTeam, INVITABLE, canManageRole } from "@/lib/team";
import { inviteAction, revokeAction, roleAction, removeAction, reactivateAction } from "../../team-actions";
import { dt } from "@/lib/format";
import { getLang } from "@/lib/i18n";
export default async function Team({ searchParams }: { searchParams: Promise<{ e?: string; ok?: string }> }) {
  const u = await requireUser("merchant", "team:manage"); const { e, ok } = await searchParams; const lang = await getLang();
  const { members, invites } = await listTeam(u.org_id!);
  const roles = INVITABLE.filter((r) => canManageRole(u.role, r));
  return (<Shell title="Équipe" nav={merchantNav} user={u}><div className="space-y-6">
    <p className="text-sm"><Link className="text-brand-600" href="/dashboard/ownership">Transférer la propriété de l’entreprise →</Link></p>
    {e && <p role="alert" className="rounded bg-rose-50 p-2 text-sm text-rose-700">{e}</p>}{ok && <p role="status" className="rounded bg-emerald-50 p-2 text-sm text-emerald-700">OK</p>}
    <form action={inviteAction} className="card grid gap-2 md:grid-cols-4"><input className="input md:col-span-2" name="email" type="email" required placeholder="email@exemple.dz" /><select className="input" name="role">{roles.map((r) => <option key={r}>{r}</option>)}</select><button className="btn">Inviter</button>
      <p className="text-xs text-zinc-500 md:col-span-4">L’invitation expire dans 7 jours. Le propriétaire est le seul à pouvoir attribuer le rôle administrateur ; les droits financiers restent séparés (le créateur d’un virement ne peut pas l’approuver).</p></form>
    {invites.length > 0 && <div className="card"><h3 className="mb-2 font-semibold">Invitations en attente</h3>{invites.map((i) => <form key={i.id} action={revokeAction} className="flex items-center justify-between border-t py-2 text-sm first:border-0"><input type="hidden" name="id" value={i.id} /><span>{i.email} · <span className="font-mono">{i.role}</span> · exp. {dt(i.expires_at, lang)}</span><button className="btn-ghost">Révoquer</button></form>)}</div>}
    <div className="card"><h3 className="mb-2 font-semibold">Membres</h3>{members.map((m) => { const me = m.id === u.id, manage = !me && canManageRole(u.role, m.role); return (
      <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-2 text-sm first:border-0"><span><b>{m.name}</b> <span className="text-zinc-500">{m.email}</span>{m.disabled_at && <span className="ml-2 rounded bg-zinc-200 px-1 text-xs">désactivé</span>}{m.totp_enabled && <span className="ml-2 text-xs text-emerald-600">2FA</span>}</span>
        {manage ? <span className="flex items-center gap-2">
          {!m.disabled_at && <form action={roleAction} className="flex gap-1"><input type="hidden" name="id" value={m.id} /><select className="input !w-auto" name="role" defaultValue={m.role}>{roles.map((r) => <option key={r}>{r}</option>)}</select><button className="btn-ghost">Changer</button></form>}
          <form action={m.disabled_at ? reactivateAction : removeAction}><input type="hidden" name="id" value={m.id} /><button className="btn-ghost">{m.disabled_at ? "Réactiver" : "Retirer"}</button></form></span> : <span className="font-mono text-xs">{m.role}{me ? " (vous)" : ""}</span>}</div>); })}</div>
  </div></Shell>);
}
