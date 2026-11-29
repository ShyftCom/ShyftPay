import { notFound } from "next/navigation";
import Link from "next/link";
import { q } from "@/lib/db";
import { dt } from "@/lib/format";
/** Development mailbox for the sandbox provider. Disabled in production. */
export const dynamic = "force-dynamic";
export default async function DevMail() {
  if (process.env.NODE_ENV === "production") notFound();
  const rows = await q<{ id: string; to_email: string; subject: string; template: string; kind: string; status: string; created_at: string }>("select id,to_email,subject,template,kind,status,created_at from email_messages order by created_at desc limit 100");
  return (
    <div className="mx-auto max-w-4xl space-y-4 p-6"><h1 className="text-xl font-semibold">Boîte mail de développement</h1><p className="text-sm text-amber-800 bg-amber-50 rounded p-3">Fournisseur sandbox : rien n’est envoyé. Cette page n’existe pas en production.</p>
      <div className="card overflow-x-auto p-0"><table className="w-full text-sm"><thead className="bg-zinc-50 text-left text-xs text-zinc-500"><tr><th className="p-3">Date</th><th>À</th><th>Objet</th><th>Modèle</th><th>Statut</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id} className="border-t"><td className="p-3 whitespace-nowrap">{dt(r.created_at)}</td><td>{r.to_email}</td><td><Link className="text-brand-600" href={`/dev/mail/${r.id}`}>{r.subject}</Link></td><td className="text-xs">{r.template} ({r.kind})</td><td className="text-xs">{r.status}</td></tr>)}</tbody></table>{!rows.length && <p className="p-6 text-sm text-zinc-500">Aucun email.</p>}</div></div>);
}
