import { notFound } from "next/navigation";
import { q } from "@/lib/db";
export const dynamic = "force-dynamic";
export default async function DevMailView({ params }: { params: Promise<{ id: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { id } = await params; if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const m = (await q<{ to_email: string; subject: string; html: string; headers: Record<string, string>; status: string }>("select to_email,subject,html,headers,status from email_messages where id=$1", [id]))[0]; if (!m) notFound();
  return (
    <div className="mx-auto max-w-3xl space-y-3 p-6 text-sm"><div className="card"><div><b>À :</b> {m.to_email}</div><div><b>Objet :</b> {m.subject}</div><div><b>Statut :</b> {m.status}</div>{Object.keys(m.headers).length > 0 && <pre className="mt-2 overflow-x-auto rounded bg-zinc-50 p-2 text-xs">{JSON.stringify(m.headers, null, 1)}</pre>}</div>
      <iframe title="aperçu" sandbox="allow-same-origin" src={`/dev/mail/${id}/raw`} className="h-[640px] w-full rounded-xl border bg-white" /></div>);
}
