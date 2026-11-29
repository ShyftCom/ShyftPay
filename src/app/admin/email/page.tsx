import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { dt } from "@/lib/format";
import { Shell, Stat } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { Panel, RefTable, Notice, TD, TDM, TR } from "@/components/ref";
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
    <Shell title="Emails & notifications" sub="File d’envoi, domaine d’expédition, webhook fournisseur et listes de suppression." chip="SANDBOX" nav={adminNav} user={u}>
      {m && <Notice>{m}</Notice>}
      <Notice tone={prov?.sandbox ? "warn" : prov ? "ok" : "error"}>{prov ? `Fournisseur : ${prov.name}${prov.sandbox ? " (sandbox — rien n’est envoyé ; voir /dev/mail)" : ""}` : "Aucun fournisseur configuré (EMAIL_PROVIDER / BREVO_API_KEY) : les messages restent en file d’attente."}</Notice>
      <div className="mb-space-lg grid grid-cols-2 lg:grid-cols-5 gap-gutter"><Stat label="En file" value={(st.queued ?? 0) + (st.sending ?? 0)} /><Stat label="Envoyés" value={st.sent ?? 0} /><Stat label="Échecs" value={st.failed ?? 0} /><Stat label="Supprimés" value={st.suppressed ?? 0} /><Stat label="Rebonds / plaintes" value={(st.bounced ?? 0) + (st.complained ?? 0)} /></div>
      <div className="grid gap-gutter lg:grid-cols-2">
        <Panel title="Domaine d’envoi" sub="SPF / DKIM / DMARC"><p className="mb-space-sm font-label-sm text-label-sm text-outline">Transactionnel : <code className="font-metric-table">{FROM.transactional().email}</code> · Marketing : <code className="font-metric-table">{FROM.marketing().email}</code> (adresses et flux séparés).</p>
          <form action={domainCheck} className="grid gap-space-sm md:grid-cols-2"><input name="domain" className="input md:col-span-2" defaultValue={domain} required /><input name="selector" className="input" placeholder="Sélecteur DKIM (ex: mail)" /><input name="include" className="input" placeholder="include SPF du fournisseur" /><button className="btn md:col-span-2">Vérifier le DNS</button></form>
          <p className="mt-space-sm font-label-sm text-label-sm text-outline">Vérification DNS réelle (TXT). DMARC recommandé : <code className="font-metric-table">v=DMARC1; p=quarantine; rua=mailto:…</code></p></Panel>
        <Panel title="Webhook fournisseur"><p className="mb-space-sm font-label-md text-label-md text-on-surface-variant">POST <code className="font-metric-table">/api/email/webhook</code> avec <code className="font-metric-table">Authorization: Bearer $EMAIL_WEBHOOK_SECRET</code>. Événements : delivered, hard_bounce, soft_bounce, spam/complaint, unsubscribed, opened, click (noms Brevo, à vérifier à l’intégration). Un rebond dur ou une plainte supprime l’adresse de tous les envois.</p>
          <form action={addSuppression} className="grid gap-space-sm md:grid-cols-3"><input name="email" type="email" className="input" placeholder="email" required /><select name="scope" className="input"><option value="all">Tous envois</option><option value="marketing">Marketing</option></select><input name="reason" className="input" placeholder="motif" /><button className="btn md:col-span-3">Ajouter à la liste de suppression</button></form></Panel></div>
      <Panel className="mt-space-lg" title="Derniers messages" flush>
        <RefTable heads={["Date", "Destinataire", "Modèle", "Statut", ["", "right"]]} count={recent.length} empty="Aucun message.">
          {recent.map((r) => <tr key={r.id} className={TR}><td className={TDM}>{dt(r.created_at)}</td><td className={TDM}>{mask(r.to_email)}</td><td className={TD}><span className="font-label-md text-label-md text-on-surface">{r.template}</span> <span className="font-metric-table text-body-sm text-outline">({r.kind})</span></td><td className={TD}><span className="font-label-md text-label-md text-on-surface-variant">{r.status}{r.attempts > 0 && ` · ${r.attempts} essai(s)`}</span>{r.error && <div className="font-label-sm text-label-sm text-error">{r.error}</div>}</td><td className={`${TD} text-right`}>{["failed", "queued"].includes(r.status) && <form action={retryMail.bind(null, r.id)}><button className="font-label-sm text-label-sm text-primary hover:underline cursor-pointer">Réessayer</button></form>}</td></tr>)}
        </RefTable>
      </Panel>
      <Panel className="mt-space-lg" title="Liste de suppression"><div className="divide-y divide-surface-container">{sup.map((s) => <div key={s.email + s.scope} className="flex items-center gap-space-sm py-2"><span className="font-metric-table text-body-sm text-on-surface">{mask(s.email)}</span><span className="chip bg-surface-container-highest text-on-surface-variant">{s.scope}</span><span className="font-label-sm text-label-sm text-outline">{s.reason} · {dt(s.created_at)}</span><form className="ms-auto" action={removeSuppression.bind(null, s.email, s.scope)}><button className="font-label-sm text-label-sm text-error hover:underline cursor-pointer">Retirer</button></form></div>)}{!sup.length && <p className="font-label-md text-label-md text-outline">Aucune adresse supprimée.</p>}</div></Panel>
    </Shell>);
}
