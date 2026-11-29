import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { dt } from "@/lib/format";
import { Shell, Stat } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { getMailProvider, queueStats, FROM } from "@/lib/mail";
import { retryMail, addSuppression, removeSuppression, domainCheck } from "../../mail-actions";
const mask = (e: string) => e.replace(/^(.).*(@.*)$/, "$1***$2");
export default async function EmailAdmin({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("staff", "email:manage"); const { m } = await searchParams;
  const prov = getMailProvider(); const st = await queueStats();
  const recent = await q<{ id: string; to_email: string; subject: string; template: string; kind: string; status: string; attempts: number; error: string | null; created_at: string }>("select id,to_email,subject,template,kind,status,attempts,error,created_at from email_messages order by created_at desc limit 40");
  const sup = await q<{ email: string; scope: string; reason: string; created_at: string }>("select email,scope,reason,created_at from email_suppressions order by created_at desc limit 50");
  const domain = (FROM.transactional().email.split("@")[1] ?? "");
  return (
    <Shell title="Emails & notifications" nav={adminNav} user={u}>
      {m && <p className="mb-4 rounded bg-brand-50 p-3 text-sm">{m}</p>}
      <p className={`mb-4 rounded p-3 text-sm ${prov?.sandbox ? "bg-amber-50 text-amber-800" : prov ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-800"}`}>{prov ? `Fournisseur : ${prov.name}${prov.sandbox ? " (sandbox — rien n’est envoyé ; voir /dev/mail)" : ""}` : "Aucun fournisseur configuré (EMAIL_PROVIDER / BREVO_API_KEY) : les messages restent en file d’attente."}</p>
      <div className="mb-4 grid gap-4 md:grid-cols-5"><Stat label="En file" value={(st.queued ?? 0) + (st.sending ?? 0)} /><Stat label="Envoyés" value={st.sent ?? 0} /><Stat label="Échecs" value={st.failed ?? 0} /><Stat label="Supprimés" value={st.suppressed ?? 0} /><Stat label="Rebonds / plaintes" value={(st.bounced ?? 0) + (st.complained ?? 0)} /></div>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card space-y-2 text-sm"><h2 className="font-medium">Domaine d’envoi (SPF / DKIM / DMARC)</h2><p className="text-xs text-zinc-500">Transactionnel : <code>{FROM.transactional().email}</code> · Marketing : <code>{FROM.marketing().email}</code> (adresses et flux séparés).</p>
          <form action={domainCheck} className="grid gap-2 md:grid-cols-2"><input name="domain" className="input md:col-span-2" defaultValue={domain} required /><input name="selector" className="input" placeholder="Sélecteur DKIM (ex: mail)" /><input name="include" className="input" placeholder="include SPF du fournisseur" /><button className="btn md:col-span-2">Vérifier le DNS</button></form>
          <p className="text-xs text-zinc-500">Vérification DNS réelle (TXT). Enregistrements requis fournis par votre fournisseur ; DMARC recommandé : <code>v=DMARC1; p=quarantine; rua=mailto:…</code></p></section>
        <section className="card space-y-2 text-sm"><h2 className="font-medium">Webhook fournisseur</h2><p>POST <code>/api/email/webhook</code> avec <code>Authorization: Bearer $EMAIL_WEBHOOK_SECRET</code>. Événements : delivered, hard_bounce, soft_bounce, spam/complaint, unsubscribed, opened, click (noms Brevo, à vérifier à l’intégration). Un rebond dur ou une plainte supprime l’adresse de tous les envois.</p>
          <form action={addSuppression} className="grid gap-2 md:grid-cols-3"><input name="email" type="email" className="input" placeholder="email" required /><select name="scope" className="input"><option value="all">Tous envois</option><option value="marketing">Marketing</option></select><input name="reason" className="input" placeholder="motif" /><button className="btn md:col-span-3">Ajouter à la liste de suppression</button></form></section></div>
      <section className="card mt-4 overflow-x-auto p-0"><h2 className="p-3 font-medium">Derniers messages</h2><table className="w-full text-sm"><thead className="bg-zinc-50 text-left text-xs text-zinc-500"><tr><th className="p-3">Date</th><th>Destinataire</th><th>Modèle</th><th>Statut</th><th></th></tr></thead>
        <tbody>{recent.map((r) => <tr key={r.id} className="border-t"><td className="p-3 whitespace-nowrap">{dt(r.created_at)}</td><td className="font-mono text-xs">{mask(r.to_email)}</td><td className="text-xs">{r.template} ({r.kind})</td><td className="text-xs">{r.status}{r.attempts > 0 && ` · ${r.attempts} essai(s)`}{r.error && <div className="text-rose-600">{r.error}</div>}</td><td className="p-2">{["failed", "queued"].includes(r.status) && <form action={retryMail.bind(null, r.id)}><button className="text-xs text-brand-600 underline">Réessayer</button></form>}</td></tr>)}</tbody></table></section>
      <section className="card mt-4 text-sm"><h2 className="mb-2 font-medium">Liste de suppression</h2>{sup.map((s) => <div key={s.email + s.scope} className="flex items-center gap-3 border-t py-1"><span className="font-mono text-xs">{mask(s.email)}</span><span className="text-xs">{s.scope}</span><span className="text-xs text-zinc-500">{s.reason} · {dt(s.created_at)}</span><form className="ml-auto" action={removeSuppression.bind(null, s.email, s.scope)}><button className="text-xs text-rose-600 underline">Retirer</button></form></div>)}{!sup.length && <p className="text-zinc-500">Aucune adresse supprimée.</p>}</section>
    </Shell>);
}
