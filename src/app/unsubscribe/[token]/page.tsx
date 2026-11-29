import { verifyToken } from "@/lib/crypto";
import { doUnsubscribe } from "../../mail-actions";
export default async function Unsub({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ done?: string; bad?: string }> }) {
  const { token } = await params; const { done, bad } = await searchParams; const valid = !!verifyToken("unsub", token);
  return (
    <div className="mx-auto mt-24 max-w-sm"><div className="card space-y-4"><h1 className="text-lg font-semibold">Désabonnement / Unsubscribe</h1>
      {done ? <p className="rounded bg-emerald-50 p-3 text-sm text-emerald-800">Vous êtes désabonné(e) de ces communications. / You have been unsubscribed.</p> : !valid || bad ? <p className="rounded bg-rose-50 p-3 text-sm text-rose-700">Lien invalide. / Invalid link.</p> : <><p className="text-sm text-zinc-600">Confirmez pour ne plus recevoir ces emails. / Confirm to stop receiving these emails.</p><form action={doUnsubscribe.bind(null, token)}><button className="btn w-full">Me désabonner / Unsubscribe</button></form></>}</div></div>);
}
