import { notFound } from "next/navigation";
import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { getT } from "@/lib/i18n";
import { Shell, Badge } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import { campaignStats } from "@/lib/marketing";
import { testCampaign, launchCampaign } from "../../../mail-actions";
export default async function CampaignPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("merchant", "payments:read"); const { t } = await getT(); const { id } = await params; const { m } = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const c = (await q<{ name: string; subject: string; body: string; postal_address: string; status: string; recipients: number; org: string }>("select c.name,c.subject,c.body,c.postal_address,c.status,c.recipients,o.name org from campaigns c join organizations o on o.id=c.org_id where c.id=$1 and c.org_id=$2", [id, u.org_id]))[0]; if (!c) notFound();
  const st = await campaignStats(id); const manage = can(u.role, "marketing:manage");
  return (
    <Shell title={`Campagne · ${c.name}`} nav={merchantNav} user={u}>
      {m && <p className="mb-4 rounded bg-brand-50 p-3 text-sm">{m}</p>}
      <div className="grid gap-4 lg:grid-cols-3"><div className="space-y-4 lg:col-span-2"><div className="card"><div className="mb-2 flex items-center gap-2 text-sm"><Badge s={c.status === "sent" ? "succeeded" : c.status === "draft" ? "draft" : "pending"} /><b>{c.subject}</b></div><iframe title="aperçu" sandbox="allow-same-origin" src={`/api/marketing/${id}/preview`} className="h-[460px] w-full rounded border bg-white" /></div></div>
        <div className="space-y-4"><div className="card grid grid-cols-2 gap-3 text-center text-sm">{[["Destinataires", c.recipients], ["En file", st.queued], ["Envoyés", st.sent], ["Échecs", st.failed], ["Exclus", st.suppressed], ["Rebonds", Number(st.bounced) + Number(st.complained)], ["Ouvertures", st.opened], ["Clics", st.clicked]].map(([k, v]) => <div key={String(k)}><div className="text-xl font-semibold tabular-nums">{v}</div><div className="text-xs text-zinc-500">{k}</div></div>)}</div>
          <p className="text-xs text-zinc-500">Ouvertures/clics proviennent des événements du fournisseur (pas de pixel espion ShyftPay).</p>
          {manage && c.status === "draft" && <><form action={testCampaign.bind(null, id)} className="card flex gap-2 text-sm"><input name="to" type="email" className="input" placeholder="Email de test" required /><button className="btn-ghost">Test</button></form><form action={launchCampaign.bind(null, id)} className="card"><button className="btn w-full">Envoyer à {t("c.send") && "tous les abonnés ciblés"}</button></form></>}</div></div>
    </Shell>);
}
